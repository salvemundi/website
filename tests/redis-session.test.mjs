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

    beforeEach(() => {
        process.env.REDIS_URL = 'redis://default:test@127.0.0.1:6379';
        warnCalls.length = 0;
        errorCalls.length = 0;
        infoCalls.length = 0;
    });

    afterEach(() => {
        if (originalRedisUrl === undefined) {
            delete process.env.REDIS_URL;
        } else {
            process.env.REDIS_URL = originalRedisUrl;
        }
        globalThis.fetch = originalFetch;
    });

    test('getRedis awaits cold-start ready state and configures enableOfflineQueue: false', async () => {
        const { getRedis } = await import(`../apps/frontend/src/server/auth/redis-client.ts?coldstart=${Date.now()}`);
        const client = await getRedis();

        expect(capturedRedisOptions?.enableOfflineQueue).toBe(false);
        expect(capturedRedisOptions?.maxRetriesPerRequest).toBe(1);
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
});
