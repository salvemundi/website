import { headers } from 'next/headers';
import { getReadyRedis, markRedisUnavailable } from './redis-client';
import { extractSessionTokenFromHeaders } from './redis-session/utils';

export async function clearSessionCache(): Promise<boolean> {
    try {
        const requestHeaders = await headers();
        const sessionToken = extractSessionTokenFromHeaders(requestHeaders);

        if (sessionToken) {
            const redis = getReadyRedis();
            if (!redis) {
                return false;
            }
            await redis.del(`session:${sessionToken}`);
            return true;
        }
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        markRedisUnavailable(typedError.message, '[session-utils.ts][clearSessionCache]');
    }
    return false;
}