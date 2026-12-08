import 'server-only';
import { getReadyRedis } from '@/server/auth/redis-client';
import { logWarn } from '@/server/utils/logger';

export const WRAPPED_AGG_TTL_SECONDS = 900; // 15 minuten
export const WRAPPED_USER_TTL_SECONDS = 300; // 5 minuten
const REDIS_OP_TIMEOUT_MS = 500;

const inFlightComputations = new Map<string, Promise<unknown>>();

export function getWrappedAggregateCacheKey(year: number): string {
    return `wrapped:v3:agg:${year}`;
}

export function getWrappedUserCacheKey(year: number, userId: string): string {
    return `wrapped:v3:${year}:${userId}`;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Redis timeout after ${timeoutMs}ms`)), timeoutMs);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}

async function readCache<T>(key: string): Promise<T | null> {
    const redis = getReadyRedis();
    if (!redis) return null;
    try {
        const raw = await withTimeout(redis.get(key), REDIS_OP_TIMEOUT_MS);
        if (!raw) return null;
        return JSON.parse(raw) as T;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logWarn(`[samu-wrapped.cache.ts] Redis read fallback (${key}): ${message}`);
        return null;
    }
}

async function writeCache<T>(key: string, ttlSeconds: number, value: T): Promise<void> {
    const redis = getReadyRedis();
    if (!redis) return;
    try {
        await withTimeout(redis.set(key, JSON.stringify(value), 'EX', ttlSeconds), REDIS_OP_TIMEOUT_MS);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logWarn(`[samu-wrapped.cache.ts] Redis write skipped (${key}): ${message}`);
    }
}

/**
 * Leest uit Redis met in-process singleflight deduplicatie en veilige fallback als Redis down is.
 */
export async function getOrComputeWrappedCache<T>(
    key: string,
    ttlSeconds: number,
    compute: () => Promise<T>
): Promise<T> {
    const cached = await readCache<T>(key);
    if (cached !== null) return cached;

    const existing = inFlightComputations.get(key) as Promise<T> | undefined;
    if (existing) return existing;

    const task = (async (): Promise<T> => {
        const value = await compute();
        await writeCache(key, ttlSeconds, value);
        return value;
    })().finally(() => {
        inFlightComputations.delete(key);
    });

    inFlightComputations.set(key, task);
    return task;
}
