import { headers } from 'next/headers';
import { getReadyRedis, markRedisUnavailable } from './redis-client';
import {
    extractVerifiedSessionCacheKeyFromHeaders,
    getSessionCacheKey,
    getUserSessionsIndexKey,
} from './redis-session/utils';

export async function clearSessionCache(): Promise<boolean> {
    try {
        const requestHeaders = await headers();
        const cacheId = extractVerifiedSessionCacheKeyFromHeaders(requestHeaders);

        if (cacheId) {
            const redis = getReadyRedis();
            if (!redis) {
                return false;
            }
            await redis.del(getSessionCacheKey(cacheId));
            return true;
        }
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        markRedisUnavailable(typedError.message, '[session-utils.ts][clearSessionCache]');
    }
    return false;
}

/**
 * Invalidates all cached Redis sessions belonging to `userId` via the per-user index set.
 */
export async function invalidateUserSessionsCache(userId: string): Promise<boolean> {
    if (!userId) return false;
    try {
        const redis = getReadyRedis();
        if (!redis) {
            return false;
        }

        const indexKey = getUserSessionsIndexKey(userId);
        const sessionKeys = await redis.smembers(indexKey);
        const keysToDelete = [...sessionKeys, indexKey];
        if (keysToDelete.length > 0) {
            await redis.del(...keysToDelete);
        }
        return true;
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        markRedisUnavailable(typedError.message, '[session-utils.ts][invalidateUserSessionsCache]');
        return false;
    }
}
