import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const TEST_AUTH_SECRET = 'test-better-auth-secret-at-least-32-bytes-long';

function signSessionCookie(token, secret = TEST_AUTH_SECRET) {
    const signature = crypto.createHmac('sha256', secret).update(token).digest('base64');
    return encodeURIComponent(`${token}.${signature}`);
}

class FakeRedis extends EventEmitter {
    status = 'wait';
    connectCalls = 0;
    getCalls = 0;
    store = new Map();
    sets = new Map();
    deletedKeys = [];
    getImpl = async (key) => this.store.get(key) ?? null;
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

    async set(key, value) {
        this.store.set(key, value);
        return 'OK';
    }

    async del(...keys) {
        let count = 0;
        for (const key of keys) {
            this.deletedKeys.push(key);
            if (this.store.delete(key)) count += 1;
            if (this.sets.delete(key)) count += 1;
        }
        return count;
    }

    async sadd(key, member) {
        const set = this.sets.get(key) ?? new Set();
        set.add(member);
        this.sets.set(key, set);
        return 1;
    }

    async smembers(key) {
        return [...(this.sets.get(key) ?? new Set())];
    }

    async expire() {
        return 1;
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

function createMockRequest(sessionToken, rawSignedCookie) {
    const cookieValue = rawSignedCookie ?? signSessionCookie(sessionToken);
    const cookieHeader = `better-auth.session_token=${cookieValue}`;
    return {
        headers: new Headers({ cookie: cookieHeader, host: 'localhost:3000' }),
        cookies: {
            get: (name) => (name === 'better-auth.session_token' ? { value: cookieValue } : undefined),
        },
        nextUrl: new URL('http://localhost:3000/beheer'),
    };
}

describe('Redis client & SessionService fast-fail', () => {
    const originalRedisUrl = process.env.REDIS_URL;
    const originalAuthSecret = process.env.BETTER_AUTH_SECRET;
    const originalFetch = globalThis.fetch;
    const originalDateNow = Date.now;

    beforeEach(() => {
        process.env.REDIS_URL = 'redis://default:test@127.0.0.1:6379';
        process.env.BETTER_AUTH_SECRET = TEST_AUTH_SECRET;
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
        if (originalAuthSecret === undefined) {
            delete process.env.BETTER_AUTH_SECRET;
        } else {
            process.env.BETTER_AUTH_SECRET = originalAuthSecret;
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
        fake.getImpl = async () =>
            JSON.stringify({
                user: { id: 'u1' },
                session: { expiresAt: new Date(Date.now() + 60_000).toISOString() },
            });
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

    test('tampered or unsigned cookie signature never hits Redis and Authorization: Bearer is ignored', async () => {
        const {
            verifyAndHashSignedSessionCookie,
            extractVerifiedSessionCacheKeyFromHeaders,
        } = await import('../apps/frontend/src/server/auth/redis-session/utils.ts');
        const { getRedis } = await import('../apps/frontend/src/server/auth/redis-client.ts');
        const { SessionService } = await import('../apps/frontend/src/server/security/SessionService.ts');

        const validCookie = signSessionCookie('real-token');
        expect(verifyAndHashSignedSessionCookie(validCookie)).toBeDefined();
        expect(verifyAndHashSignedSessionCookie('real-token.forged-sig')).toBeUndefined();
        expect(verifyAndHashSignedSessionCookie('real-token')).toBeUndefined();

        const bearerOnlyHeaders = new Headers({
            authorization: `Bearer ${validCookie}`,
        });
        expect(extractVerifiedSessionCacheKeyFromHeaders(bearerOnlyHeaders)).toBeUndefined();

        const fake = await getRedis();
        fake.getCalls = 0;
        fake.getImpl = async () =>
            JSON.stringify({
                user: { id: 'u1' },
                session: { expiresAt: new Date(Date.now() + 60_000).toISOString() },
            });

        let fetchCalled = 0;
        globalThis.fetch = async () => {
            fetchCalled += 1;
            return new Response('null', { status: 200 });
        };

        const service = new SessionService();
        const forgedReq = createMockRequest('real-token', 'real-token.tampered');
        const res = await service.resolveProxySession(forgedReq, {
            clientIp: '127.0.0.1',
            publicUrl: 'http://localhost:3000',
        });

        expect(res.hasSession).toBe(false);
        expect(fake.getCalls).toBe(0);
        expect(fetchCalled).toBe(1);
    });

    test('expired or corrupt cached session fails closed and deletes stale Redis key', async () => {
        const { getRedis } = await import('../apps/frontend/src/server/auth/redis-client.ts');
        const { SessionService } = await import('../apps/frontend/src/server/security/SessionService.ts');
        const {
            verifyAndHashSignedSessionCookie,
            getSessionCacheKey,
        } = await import('../apps/frontend/src/server/auth/redis-session/utils.ts');

        const fake = await getRedis();
        fake.deletedKeys = [];
        const signed = signSessionCookie('exp-token');
        const cacheId = verifyAndHashSignedSessionCookie(signed);
        const cacheKey = getSessionCacheKey(cacheId);

        fake.store.set(
            cacheKey,
            JSON.stringify({
                user: { id: 'u-exp' },
                session: { expiresAt: new Date(Date.now() - 5_000).toISOString() },
            })
        );
        fake.getImpl = async (key) => fake.store.get(key) ?? null;

        globalThis.fetch = async () => new Response('null', { status: 200 });

        const service = new SessionService();
        const res = await service.resolveProxySession(createMockRequest('exp-token', signed), {
            clientIp: '127.0.0.1',
            publicUrl: 'http://localhost:3000',
        });

        expect(res.hasSession).toBe(false);
        expect(fake.deletedKeys).toContain(cacheKey);
        expect(fake.store.has(cacheKey)).toBe(false);
    });

    test('invalidateUserSessionsCache and revoke-other-sessions purge all cached sessions of the user', async () => {
        const { getRedis } = await import('../apps/frontend/src/server/auth/redis-client.ts');
        const { invalidateUserSessionsCache } = await import('../apps/frontend/src/server/auth/session-utils.ts');
        const { createRedisSessionPlugin } = await import('../apps/frontend/src/server/auth/redis-session-plugin.ts');
        const {
            verifyAndHashSignedSessionCookie,
            getSessionCacheKey,
            getUserSessionsIndexKey,
        } = await import('../apps/frontend/src/server/auth/redis-session/utils.ts');

        const fake = await getRedis();
        fake.store.clear();
        fake.sets.clear();
        fake.deletedKeys = [];

        const cookieA = signSessionCookie('tok-a');
        const cookieB = signSessionCookie('tok-b');
        const keyA = getSessionCacheKey(verifyAndHashSignedSessionCookie(cookieA));
        const keyB = getSessionCacheKey(verifyAndHashSignedSessionCookie(cookieB));
        const indexKey = getUserSessionsIndexKey('user-multi');

        const payload = JSON.stringify({
            user: { id: 'user-multi' },
            session: { expiresAt: new Date(Date.now() + 120_000).toISOString() },
        });
        await fake.set(keyA, payload);
        await fake.set(keyB, payload);
        await fake.sadd(indexKey, keyA);
        await fake.sadd(indexKey, keyB);
        fake.getImpl = async (key) => fake.store.get(key) ?? null;

        // 1. Trigger revoke-other-sessions hook via plugin
        const plugin = createRedisSessionPlugin({});
        const revokeHook = plugin.hooks.before[1];
        expect(revokeHook.matcher({ path: '/revoke-other-sessions' })).toBe(true);
        await revokeHook.handler({
            path: '/revoke-other-sessions',
            headers: new Headers({ cookie: `better-auth.session_token=${cookieA}` }),
        });

        expect(fake.store.has(keyA)).toBe(false);
        expect(fake.store.has(keyB)).toBe(false);
        expect(fake.sets.has(indexKey)).toBe(false);

        // 2. Direct permission-change invalidation via invalidateUserSessionsCache
        await fake.set(keyA, payload);
        await fake.set(keyB, payload);
        await fake.sadd(indexKey, keyA);
        await fake.sadd(indexKey, keyB);

        const ok = await invalidateUserSessionsCache('user-multi');
        expect(ok).toBe(true);
        expect(fake.store.has(keyA)).toBe(false);
        expect(fake.store.has(keyB)).toBe(false);
    });
});
