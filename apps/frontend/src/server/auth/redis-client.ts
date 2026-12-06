import { Redis } from "ioredis";
import { logInfo, logWarn } from '@/server/utils/logger';
import { dispatchServerTelemetryEvent } from '@/server/utils/error-telemetry';

const REDIS_CONNECT_TIMEOUT_MS = 5000;
const REDIS_KEEP_ALIVE_MS = 30_000;
const REDIS_CIRCUIT_COOLDOWN_MS = 15_000;
const REDIS_LOG_THROTTLE_MS = 30_000;
const REDIS_ALERT_FAILURE_THRESHOLD = 3;
const REDIS_ALERT_MIN_OUTAGE_MS = 2_000;
const REDIS_ALERT_WINDOW_MS = 60_000;
const REDIS_ALERT_FINGERPRINT = 'infra:redis:circuit_opened:session_cache';

function resolveRedisUrl(): string | undefined {
    const directUrl = process.env.REDIS_URL;
    if (directUrl) return directUrl;

    const host = process.env.INTERNAL_REDIS_HOST || process.env.REDIS_HOST;
    if (!host) return undefined;

    const port = process.env.INTERNAL_REDIS_PORT || process.env.REDIS_PORT || '6379';
    const password = process.env.REDIS_PASSWORD;

    return password
        ? `redis://default:${encodeURIComponent(password)}@${host}:${port}`
        : `redis://${host}:${port}`;
}

let redisClient: Redis | null = null;
let connectPromise: Promise<void> | null = null;
let unavailableUntil = 0;
let wasUnavailable = false;
let lastWarnAt = 0;
let consecutiveFailures = 0;
let firstFailureAt = 0;
let lastFailureAt = 0;
let circuitAlertSent = false;

function logThrottledRedisWarn(context: string, reason: string): void {
    const now = Date.now();
    if (now - lastWarnAt < REDIS_LOG_THROTTLE_MS) {
        return;
    }
    lastWarnAt = now;
    logWarn(`${context} ${reason}`);
}

function dispatchRedisCircuitOpenedAlert(context: string, reason: string, outageDurationMs: number): void {
    const shortReason = reason.length > 200 ? `${reason.slice(0, 200)}…` : reason;

    void dispatchServerTelemetryEvent({
        action: 'infra.redis.circuit_opened',
        stream: 'alert',
        domain: 'infra',
        severity: 'critical',
        outcome: 'failure',
        actorType: 'system',
        actorLabel: 'Redis Client',
        resourceType: 'redis',
        resourceId: 'session_cache',
        resourceLabel: 'Redis Session Cache',
        fingerprint: REDIS_ALERT_FINGERPRINT,
        summary: `Redis circuit breaker geopend (${context}): ${shortReason}`,
        errorMessage: reason,
        metadata: {
            context,
            consecutive_failures: consecutiveFailures,
            outage_duration_ms: outageDurationMs,
            cooldown_ms: REDIS_CIRCUIT_COOLDOWN_MS,
        },
    }).catch(() => undefined);
}

export function markRedisUnavailable(reason: string, context = '[redis-client.ts]'): void {
    const now = Date.now();
    unavailableUntil = now + REDIS_CIRCUIT_COOLDOWN_MS;
    wasUnavailable = true;

    if (lastFailureAt === 0 || now - lastFailureAt > REDIS_ALERT_WINDOW_MS) {
        consecutiveFailures = 1;
        firstFailureAt = now;
        circuitAlertSent = false;
    } else {
        consecutiveFailures += 1;
    }
    lastFailureAt = now;

    logThrottledRedisWarn(context, `Redis unavailable (fast-fail for ${REDIS_CIRCUIT_COOLDOWN_MS / 1000}s): ${reason}`);

    const outageDurationMs = now - firstFailureAt;
    if (
        !circuitAlertSent &&
        consecutiveFailures >= REDIS_ALERT_FAILURE_THRESHOLD &&
        outageDurationMs >= REDIS_ALERT_MIN_OUTAGE_MS
    ) {
        circuitAlertSent = true;
        dispatchRedisCircuitOpenedAlert(context, reason, outageDurationMs);
    }
}

function isCircuitOpen(): boolean {
    return Date.now() < unavailableUntil;
}

function ensureRedisClient(): Redis | null {
    if (redisClient) return redisClient;

    const redisUrl = resolveRedisUrl();
    if (!redisUrl) {
        return null;
    }

    const client = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
        keepAlive: REDIS_KEEP_ALIVE_MS,
        lazyConnect: true,
        retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    client.on('ready', () => {
        if (wasUnavailable) {
            logInfo('[redis-client.ts] Redis connection ready (circuit closed)');
        }
        unavailableUntil = 0;
        wasUnavailable = false;
        lastWarnAt = 0;
        consecutiveFailures = 0;
        firstFailureAt = 0;
        lastFailureAt = 0;
        circuitAlertSent = false;
    });

    client.on('error', (error: Error) => {
        markRedisUnavailable(error.message, '[redis-client.ts][error]');
    });

    client.on('close', () => {
        wasUnavailable = true;
    });

    client.on('end', () => {
        wasUnavailable = true;
    });

    redisClient = client;
    return client;
}

function waitForReady(client: Redis, timeoutMs: number): Promise<void> {
    if (client.status === 'ready') {
        return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timerId);
            client.off('ready', onReady);
            client.off('error', onError);
            client.off('end', onEnd);
        };

        const onReady = () => {
            cleanup();
            resolve();
        };

        const onError = (error: Error) => {
            cleanup();
            reject(error);
        };

        const onEnd = () => {
            cleanup();
            reject(new Error('Redis connection ended before becoming ready'));
        };

        const timerId = setTimeout(() => {
            cleanup();
            reject(new Error(`Redis connection timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        client.once('ready', onReady);
        client.once('error', onError);
        client.once('end', onEnd);
    });
}

function startConnect(client: Redis): Promise<void> {
    if (client.status === 'ready') {
        return Promise.resolve();
    }

    if (connectPromise) {
        return connectPromise;
    }

    const attempt = client.status === 'wait'
        ? client.connect().then(() => waitForReady(client, REDIS_CONNECT_TIMEOUT_MS))
        : waitForReady(client, REDIS_CONNECT_TIMEOUT_MS);

    connectPromise = attempt
        .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            markRedisUnavailable(message, '[redis-client.ts][connect]');
            throw error;
        })
        .finally(() => {
            connectPromise = null;
        });

    return connectPromise;
}

export function getReadyRedis(): Redis | null {
    if (isCircuitOpen()) {
        return null;
    }

    const client = ensureRedisClient();
    if (!client) {
        return null;
    }

    if (client.status === 'ready') {
        return client;
    }

    if (client.status === 'wait') {
        void startConnect(client).catch(() => undefined);
    }

    return null;
}

export async function getRedis(): Promise<Redis> {
    const client = ensureRedisClient();
    if (!client) {
        throw new Error('Redis URL is missing and no REDIS_HOST / REDIS_PASSWORD provided.');
    }

    if (client.status === 'ready') {
        return client;
    }

    await startConnect(client);
    return client;
}