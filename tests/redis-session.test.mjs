import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';

class FakeRedis extends EventEmitter {
    status = 'wait';
    connectCalls = 0;
    getCalls = 0;
    getImpl = async () => null;
    connectImpl = async () => {
        this.status = 'connecting';
        await new Promise((resolve) => setTimeout(resolve, 10));
        this.status = 'ready';
        this.emit('ready');
    };

    async connect() {
        this.connectCalls += 1;
        await this.connectImpl();
    }

    async get(key) {
        this.getCalls += 1;
        return this.getImpl(key);
    }
}

let activeFakeRedis = null;
let capturedRedisOptions = null;
const warnCalls = [];
const errorCalls = [];
const infoCalls = [];
const telemetryCalls = [];

mock.module('ioredis', () => ({
    Redis: class MockRedis extends FakeRedis {
        constructor(_url, options) {
            super();
            capturedRedisOptions = options ?? null;
            activeFakeRedis = this;
        }
    },
}));

mock.module('@/server/utils/logger', () => ({
    logWarn: (message) => {
        warnCalls.push(message);
    },
    logInfo: (message) => {
        infoCalls.push(message);
    },
    logInternalError: (message) => {
        errorCalls.push(message);
    },
    safeConsoleError: (context, error) => {
        errorCalls.push(`${context}|${String(error)}`);
    },
}));

mock.module('@/server/utils/error-telemetry', () => ({
    dispatchServerTelemetryEvent: async (input) => {
        telemetryCalls.push(input);
        return true;
    },
}));

function createMockRequest(sessionToken) {
    const cookieHeader = `better-auth.session_token=${sessionToken}.signature`;
    return {
        headers: new Headers({ cookie: cookieHeader, host: 'localhost:3000' }),
        cookies: {
            get: (name) => (name === 'better-auth.session_token' ? { value: `${sessionToken}.signature` } : undefined),
        },
        nextUrl: new URL('http://localhost:3000/beheer'),
    };
}

describe('Redis client & SessionService fast-fail', () => {
    const originalRedisUrl = process.env.REDIS_URL;
    const originalFetch = globalThis.fetch;
    const originalDateNow = Date.now;

    beforeEach(() => {
        process.env.REDIS_URL = 'redis://default:test@127.0.0.1:6379';
        warnCalls.length = 0;
        errorCalls.length = 0;
        infoCalls.length = 0;
        telemetryCalls.length = 0;
    });

    afterEach(() => {
        if (originalRedisUrl === undefined) {
            delete process.env.REDIS_URL;
        } else {
            process.env.REDIS_URL = originalRedisUrl;
        }
        globalThis.fetch = originalFetch;
        Date.now = originalDateNow;
    });

    test('getRedis awaits cold-start ready state and configures enableOfflineQueue: false and keepAlive: 30000', async () => {
        const { getRedis } = await import(`../apps/frontend/src/server/auth/redis-client.ts?coldstart=${Date.now()}`);
        const client = await getRedis();

        expect(capturedRedisOptions?.enableOfflineQueue).toBe(false);
        expect(capturedRedisOptions?.maxRetriesPerRequest).toBe(1);
        expect(capturedRedisOptions?.keepAlive).toBe(30000);
        expect(capturedRedisOptions?.lazyConnect).toBe(true);
        expect(client.status).toBe('ready');
        expect(activeFakeRedis?.connectCalls).toBe(1);
    });

    test('getReadyRedis fast-fails when Redis is not ready and returns client once ready', async () => {
        const { getReadyRedis } = await import(`../apps/frontend/src/server/auth/redis-client.ts?ready=${Date.now()}`);

        const first = getReadyRedis();
        expect(first).toBeNull();
        expect(activeFakeRedis?.connectCalls).toBe(1);

        await new Promise((resolve) => setTimeout(resolve, 25));

        const second = getReadyRedis();
        expect(second).not.toBeNull();
        expect(second?.status).toBe('ready');
    });

    test('SessionService fast-fails during circuit cooldown without waiting for timeout or double-logging errors', async () => {
        const { getRedis } = await import('../apps/frontend/src/server/auth/redis-client.ts');
        const { SessionService } = await import('../apps/frontend/src/server/security/SessionService.ts');

        const redis = await getRedis();
        expect(redis.status).toBe('ready');
        expect(activeFakeRedis).not.toBeNull();

        globalThis.fetch = async () => new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });

        const fake = activeFakeRedis;
        fake.getCalls = 0;
        fake.getImpl = () => new Promise(() => {
            // Intentionally never resolves to simulate a stalled Redis command
        });

        const service = new SessionService();
        const req = createMockRequest('tok-timeout');

        const firstResult = await service.resolveProxySession(req, {
            clientIp: '127.0.0.1',
            publicUrl: 'http://localhost:3000',
            redisTimeoutMs: 30,
        });

        expect(firstResult.hasSession).toBe(true);
        expect(fake.getCalls).toBe(1);
        expect(errorCalls.length).toBe(0);
        expect(warnCalls.length).toBe(1);

        const startedAt = Date.now();
        const secondResult = await service.resolveProxySession(req, {
            clientIp: '127.0.0.1',
            publicUrl: 'http://localhost:3000',
            redisTimeoutMs: 500,
        });
        const elapsedMs = Date.now() - startedAt;

        expect(secondResult.hasSession).toBe(true);
        expect(fake.getCalls).toBe(1);
        expect(elapsedMs).toBeLessThan(100);
        expect(errorCalls.length).toBe(0);
        expect(warnCalls.length).toBe(1);

        // Recovery via 'ready' event closes the circuit immediately
        fake.getImpl = async () => JSON.stringify({ user: { id: 'u1' } });
        fake.emit('ready');

        const thirdResult = await service.resolveProxySession(req, {
            clientIp: '127.0.0.1',
            publicUrl: 'http://localhost:3000',
            redisTimeoutMs: 500,
        });

        expect(thirdResult.hasSession).toBe(true);
        expect(fake.getCalls).toBe(2);
    });

    test('single ECONNRESET followed by ready does not trigger infra.redis.circuit_opened alert', async () => {
        const { getRedis } = await import(`../apps/frontend/src/server/auth/redis-client.ts?single-err=${Date.now()}`);
        await getRedis();

        activeFakeRedis?.emit('error', new Error('read ECONNRESET'));
        activeFakeRedis?.emit('ready');

        expect(telemetryCalls.length).toBe(0);
    });

    test('burst of 3+ markRedisUnavailable calls within a few milliseconds followed by ready does not trigger alert', async () => {
        let fakeNow = 1_700_000_000_000;
        Date.now = () => fakeNow;

        const { getRedis, markRedisUnavailable } = await import(
            `../apps/frontend/src/server/auth/redis-client.ts?burst=${fakeNow}`
        );
        await getRedis();

        activeFakeRedis?.emit('error', new Error('read ECONNRESET'));
        fakeNow += 2;
        markRedisUnavailable('read ECONNRESET', '[SessionService.ts][resolveProxySession]');
        fakeNow += 3;
        markRedisUnavailable('read ECONNRESET', '[handlers.ts][beforeHandler]');
        fakeNow += 4;
        markRedisUnavailable('read ECONNRESET', '[redis-client.ts][connect]');

        expect(telemetryCalls.length).toBe(0);

        fakeNow += 500;
        activeFakeRedis?.emit('ready');
        expect(telemetryCalls.length).toBe(0);
    });

    test('sustained outage fires infra.redis.circuit_opened once per open cycle and resets after ready', async () => {
        let fakeNow = 1_700_000_100_000;
        Date.now = () => fakeNow;

        const { getRedis, markRedisUnavailable } = await import(
            `../apps/frontend/src/server/auth/redis-client.ts?sustained=${fakeNow}`
        );
        await getRedis();

        // First sustained outage cycle
        activeFakeRedis?.emit('error', new Error('connect ECONNREFUSED 10.0.0.5:6379'));
        fakeNow += 1_000;
        markRedisUnavailable('connect ECONNREFUSED 10.0.0.5:6379', '[redis-client.ts][connect]');
        expect(telemetryCalls.length).toBe(0);

        fakeNow += 1_200;
        markRedisUnavailable('connect ECONNREFUSED 10.0.0.5:6379', '[redis-client.ts][error]');
        expect(telemetryCalls.length).toBe(1);
        expect(telemetryCalls[0]?.action).toBe('infra.redis.circuit_opened');
        expect(telemetryCalls[0]?.stream).toBe('alert');
        expect(telemetryCalls[0]?.domain).toBe('infra');
        expect(telemetryCalls[0]?.severity).toBe('critical');
        expect(telemetryCalls[0]?.fingerprint).toBe('infra:redis:circuit_opened:session_cache');

        // Additional errors while circuit remains open must not spam alerts
        fakeNow += 2_000;
        markRedisUnavailable('connect ECONNREFUSED 10.0.0.5:6379', '[redis-client.ts][error]');
        fakeNow += 5_000;
        activeFakeRedis?.emit('error', new Error('connect ECONNREFUSED 10.0.0.5:6379'));
        expect(telemetryCalls.length).toBe(1);

        // Recovery via 'ready' resets alert state for future outages
        fakeNow += 1_000;
        activeFakeRedis?.emit('ready');

        // Second sustained outage cycle reports once again
        fakeNow += 1_000;
        activeFakeRedis?.emit('error', new Error('ETIMEDOUT'));
        fakeNow += 1_000;
        markRedisUnavailable('ETIMEDOUT', '[redis-client.ts][connect]');
        fakeNow += 1_500;
        markRedisUnavailable('ETIMEDOUT', '[redis-client.ts][error]');
        expect(telemetryCalls.length).toBe(2);
        expect(telemetryCalls[1]?.fingerprint).toBe('infra:redis:circuit_opened:session_cache');

        fakeNow += 2_000;
        markRedisUnavailable('ETIMEDOUT', '[redis-client.ts][error]');
        expect(telemetryCalls.length).toBe(2);
    });

    test('isolated failures spaced more than 60s apart without ready do not accumulate into an alert', async () => {
        let fakeNow = 1_700_000_200_000;
        Date.now = () => fakeNow;

        const { getRedis, markRedisUnavailable } = await import(
            `../apps/frontend/src/server/auth/redis-client.ts?sparse=${fakeNow}`
        );
        await getRedis();

        markRedisUnavailable('Redis timeout (500ms)', '[SessionService.ts][resolveProxySession]');
        fakeNow += 65_000;
        markRedisUnavailable('Redis timeout (500ms)', '[SessionService.ts][resolveProxySession]');
        fakeNow += 65_000;
        markRedisUnavailable('Redis timeout (500ms)', '[SessionService.ts][resolveProxySession]');
        fakeNow += 65_000;
        markRedisUnavailable('Redis timeout (500ms)', '[SessionService.ts][resolveProxySession]');

        expect(telemetryCalls.length).toBe(0);
    });
});
