import { headers } from 'next/headers';
import { getRedis } from './redis-client';
import { extractSessionTokenFromHeaders } from './redis-session/utils';
import { safeConsoleError } from '@/server/utils/logger';

export async function clearSessionCache() {
    try {
        const requestHeaders = await headers();
        const sessionToken = extractSessionTokenFromHeaders(requestHeaders);

        if (sessionToken) {
            const redis = await getRedis();
            await redis.del(`session:${sessionToken}`);
            return true;
        }
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[session-utils.ts][clearSessionCache] ', `Failed to clear session cache: ${typedError.message}`);
    }
    return false;
}