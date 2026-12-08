import { AsyncLocalStorage } from 'node:async_hooks';
import { buildFingerprint, normalizeLogEnvironment, type LogEventInput } from '@salvemundi/logging';

export type TelemetryCircuitState = 'closed' | 'open' | 'half_open';

export type TelemetryWriteFn = (input: LogEventInput) => Promise<boolean>;

export interface ErrorTelemetryConfig {
    dedupeWindowMs?: number;
    maxDedupeEntries?: number;
    maxInFlight?: number;
    circuitFailureThreshold?: number;
    circuitCooldownMs?: number;
    now?: () => number;
    env?: Record<string, string | undefined>;
    writeEvent?: TelemetryWriteFn;
    writeFallback?: (line: string) => void;
}

export interface TelemetryDispatchOptions {
    skipDedupe?: boolean;
    bypassEnvironmentGate?: boolean;
}

export interface TelemetryDispatcherSnapshot {
    circuitState: TelemetryCircuitState;
    consecutiveFailures: number;
    inFlight: number;
    dedupeSize: number;
}

const DEFAULT_DEDUPE_WINDOW_MS = 5 * 60_000;
const DEFAULT_MAX_DEDUPE_ENTRIES = 500;
const DEFAULT_MAX_IN_FLIGHT = 3;
const DEFAULT_CIRCUIT_FAILURE_THRESHOLD = 3;
const DEFAULT_CIRCUIT_COOLDOWN_MS = 60_000;

const reentrancyStorage = new AsyncLocalStorage<boolean>();

export function isErrorTelemetryEnabled(
    env: Record<string, string | undefined> = process.env
): boolean {
    const explicit = env.ENABLE_ERROR_TELEMETRY?.trim().toLowerCase();
    if (explicit === 'true' || explicit === '1') {
        return true;
    }
    if (explicit === 'false' || explicit === '0') {
        return false;
    }

    return env.NODE_ENV === 'production' && normalizeLogEnvironment(env.ENV_NAME) === 'prod';
}

function defaultWriteFallback(line: string): void {
    process.stderr.write(`${line}\n`);
}

async function defaultWriteEvent(input: LogEventInput): Promise<boolean> {
    const [{ logEvent }, { db }] = await Promise.all([
        import('@salvemundi/logging'),
        import('@/lib/database/db'),
    ]);
    return logEvent(input, db);
}

export class ErrorTelemetryDispatcher {
    private readonly dedupeWindowMs: number;
    private readonly maxDedupeEntries: number;
    private readonly maxInFlight: number;
    private readonly circuitFailureThreshold: number;
    private readonly circuitCooldownMs: number;
    private readonly now: () => number;
    private readonly getEnv: () => Record<string, string | undefined>;
    private readonly writeEvent: TelemetryWriteFn;
    private readonly writeFallback: (line: string) => void;

    private readonly recentFingerprints = new Map<string, number>();
    private inFlight = 0;
    private circuitState: TelemetryCircuitState = 'closed';
    private consecutiveFailures = 0;
    private openUntil = 0;
    private halfOpenProbeInFlight = false;

    constructor(config: ErrorTelemetryConfig = {}) {
        this.dedupeWindowMs = config.dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOW_MS;
        this.maxDedupeEntries = config.maxDedupeEntries ?? DEFAULT_MAX_DEDUPE_ENTRIES;
        this.maxInFlight = config.maxInFlight ?? DEFAULT_MAX_IN_FLIGHT;
        this.circuitFailureThreshold = config.circuitFailureThreshold ?? DEFAULT_CIRCUIT_FAILURE_THRESHOLD;
        this.circuitCooldownMs = config.circuitCooldownMs ?? DEFAULT_CIRCUIT_COOLDOWN_MS;
        this.now = config.now ?? (() => Date.now());
        this.getEnv = () => config.env ?? process.env;
        this.writeEvent = config.writeEvent ?? defaultWriteEvent;
        this.writeFallback = config.writeFallback ?? defaultWriteFallback;
    }

    public getSnapshot(): TelemetryDispatcherSnapshot {
        return {
            circuitState: this.circuitState,
            consecutiveFailures: this.consecutiveFailures,
            inFlight: this.inFlight,
            dedupeSize: this.recentFingerprints.size,
        };
    }

    private resolveFingerprint(input: LogEventInput): string {
        if (input.fingerprint && input.fingerprint.trim().length > 0) {
            return input.fingerprint.trim().slice(0, 128);
        }
        return buildFingerprint({
            action: input.action,
            domain: input.domain ?? 'systeem',
            resourceType: input.resourceType ?? input.resource?.type ?? null,
            resourceId: input.resourceId ?? input.resource?.id ?? null,
            message: input.errorMessage ?? input.message ?? input.summary ?? input.action,
        });
    }

    private isDuplicate(fingerprint: string, currentTime: number): boolean {
        const lastSeen = this.recentFingerprints.get(fingerprint);
        return lastSeen !== undefined && currentTime - lastSeen < this.dedupeWindowMs;
    }

    private recordDispatchedFingerprint(fingerprint: string, currentTime: number): void {
        if (this.recentFingerprints.size >= this.maxDedupeEntries) {
            for (const [key, ts] of this.recentFingerprints) {
                if (currentTime - ts >= this.dedupeWindowMs) {
                    this.recentFingerprints.delete(key);
                }
            }
            if (this.recentFingerprints.size >= this.maxDedupeEntries) {
                const oldestKey = this.recentFingerprints.keys().next().value;
                if (oldestKey !== undefined) {
                    this.recentFingerprints.delete(oldestKey);
                }
            }
        }

        this.recentFingerprints.set(fingerprint, currentTime);
    }

    private recordSuccess(): void {
        this.consecutiveFailures = 0;
        this.circuitState = 'closed';
        this.openUntil = 0;
        this.halfOpenProbeInFlight = false;
    }

    private recordFailure(action: string, reason: string): void {
        this.consecutiveFailures += 1;
        const shouldOpen =
            this.circuitState === 'half_open' ||
            this.consecutiveFailures >= this.circuitFailureThreshold;

        if (shouldOpen) {
            this.circuitState = 'open';
            this.openUntil = this.now() + this.circuitCooldownMs;
        }
        this.halfOpenProbeInFlight = false;

        this.writeFallback(
            `[error-telemetry] DB write failed for ${action} (${reason}); circuit=${this.circuitState}`
        );
    }

    public async dispatch(
        input: LogEventInput,
        options: TelemetryDispatchOptions = {}
    ): Promise<boolean> {
        if (reentrancyStorage.getStore() === true) {
            return false;
        }

        if (!options.bypassEnvironmentGate && !isErrorTelemetryEnabled(this.getEnv())) {
            return false;
        }

        const currentTime = this.now();

        if (this.circuitState === 'open') {
            if (currentTime < this.openUntil) {
                return false;
            }
            this.circuitState = 'half_open';
        }

        if (this.circuitState === 'half_open' && this.halfOpenProbeInFlight) {
            return false;
        }

        if (this.inFlight >= this.maxInFlight) {
            return false;
        }

        const fingerprint = this.resolveFingerprint(input);
        if (!options.skipDedupe && this.isDuplicate(fingerprint, currentTime)) {
            return false;
        }

        const isHalfOpenProbe = this.circuitState === 'half_open';
        if (isHalfOpenProbe) {
            this.halfOpenProbeInFlight = true;
        }

        this.inFlight += 1;

        try {
            const ok = await reentrancyStorage.run(true, () =>
                this.writeEvent({ ...input, fingerprint })
            );
            if (ok) {
                if (!options.skipDedupe) {
                    this.recordDispatchedFingerprint(fingerprint, this.now());
                }
                this.recordSuccess();
                return true;
            }
            this.recordFailure(input.action, 'logEvent returned false');
            return false;
        } catch (err: unknown) {
            const reason = err instanceof Error ? err.message : String(err);
            this.recordFailure(input.action, reason);
            return false;
        } finally {
            this.inFlight = Math.max(0, this.inFlight - 1);
        }
    }
}

const defaultDispatcher = new ErrorTelemetryDispatcher();

export async function dispatchServerTelemetryEvent(
    input: LogEventInput,
    options?: TelemetryDispatchOptions
): Promise<boolean> {
    return defaultDispatcher.dispatch(input, options);
}

function parseContextTag(context: string): string {
    const bracketMatch = /^\[([^\]]+)\]/.exec(context.trim());
    return (bracketMatch?.[1] ?? context.trim()).slice(0, 120) || 'server';
}

export function reportServerConsoleError(
    sanitizedContext: string,
    sanitizedMessage: string,
    originalError?: unknown
): void {
    if (!isErrorTelemetryEnabled()) {
        return;
    }

    const sourceTag = parseContextTag(sanitizedContext);
    const shortMessage =
        sanitizedMessage.length > 160 ? `${sanitizedMessage.slice(0, 160)}…` : sanitizedMessage;

    void defaultDispatcher.dispatch({
        action: 'systeem.server.console_error',
        stream: 'telemetry',
        domain: 'systeem',
        severity: 'error',
        outcome: 'failure',
        actorType: 'system',
        actorLabel: 'Next.js Server',
        resourceType: 'server_module',
        resourceId: sourceTag,
        resourceLabel: sanitizedContext.slice(0, 255),
        summary: `${sanitizedContext}: ${shortMessage}`,
        errorMessage: sanitizedMessage,
        error: originalError,
        metadata: {
            context: sanitizedContext,
            source_tag: sourceTag,
        },
    });
}
