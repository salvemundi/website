import 'server-only';
import { getRedis } from '@/server/auth/redis-client';
import { resolveClientIpFromHeaders } from '@/server/security/client-ip';
import { headers } from 'next/headers';

async function getClientIp(): Promise<string> {
    const h = await headers();
    return resolveClientIpFromHeaders(h);
}

export async function rateLimit(key: string, limit: number = 5, windowSeconds: number = 60) {
    const client = await getRedis();
    const ip = await getClientIp();
    
    const rateLimitKey = `ratelimit:${key}:${ip}`;

    const current = await client.incr(rateLimitKey);

    if (current === 1) {
        await client.expire(rateLimitKey, windowSeconds);
    }

    const remaining = Math.max(0, limit - current);
    const ttl = await client.ttl(rateLimitKey);

    return {
        success: current <= limit,
        remaining,
        reset: Math.max(0, ttl)
    };
}

export async function checkRateLimit(
    key: string,
    limit: number = 5,
    windowSeconds: number = 60,
    errorMessage: string = 'Te veel pogingen vanaf dit IP-adres. Probeer het later opnieuw.'
) {
    const { success } = await rateLimit(key, limit, windowSeconds);
    if (!success) {
        return {
            success: false as const,
            error: errorMessage,
            message: errorMessage,
            errors: undefined
        };
    }
    return { success: true as const };
}

export async function enforceRateLimit(
    key: string,
    limit: number = 5,
    windowSeconds: number = 60,
    errorMessage: string = 'Te veel pogingen vanaf dit IP-adres. Probeer het later opnieuw.'
) {
    const { success } = await rateLimit(key, limit, windowSeconds);
    if (!success) {
        throw new Error(errorMessage);
    }
}
