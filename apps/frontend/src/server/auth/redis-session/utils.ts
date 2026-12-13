import crypto from 'crypto';
import { safeConsoleError } from '@/server/utils/logger';

export const SESSION_CACHE_MAX_TTL_SECONDS = 300;
export const USER_SESSIONS_INDEX_TTL_SECONDS = 360;

export function getSessionCacheKey(cacheId: string): string {
    return `session:${cacheId}`;
}

export function getUserSessionsIndexKey(userId: string): string {
    return `user_sessions:${userId}`;
}

/**
 * Verifies a Better Auth signed session cookie (`encodeURIComponent(`${token}.${hmacBase64}`)`)
 * using constant-time HMAC-SHA256 verification and returns a SHA-256 hex cache key.
 * Fails closed (returns `undefined`) if the secret is missing or the signature is invalid.
 */
export function verifyAndHashSignedSessionCookie(
    rawCookieValue: string | undefined | null,
    secret?: string
): string | undefined {
    if (!rawCookieValue) return undefined;

    const resolvedSecret = (secret ?? process.env.BETTER_AUTH_SECRET ?? '').trim();
    if (!resolvedSecret) return undefined;

    let decoded: string;
    try {
        decoded = decodeURIComponent(rawCookieValue.trim());
    } catch {
        return undefined;
    }

    const dotIndex = decoded.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex === decoded.length - 1) {
        return undefined;
    }

    const token = decoded.slice(0, dotIndex);
    const providedSignature = decoded.slice(dotIndex + 1);
    if (!token || !providedSignature) return undefined;

    const expectedSignature = crypto
        .createHmac('sha256', resolvedSecret)
        .update(token)
        .digest('base64');

    const providedBuf = Buffer.from(providedSignature, 'utf8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf8');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return undefined;
    }

    return crypto
        .createHash('sha256')
        .update(`${token}.${expectedSignature}`)
        .digest('hex');
}

/**
 * Extracts and cryptographically verifies the Better Auth session cookie from request headers.
 * Does not accept `Authorization: Bearer` headers.
 */
export function extractVerifiedSessionCacheKeyFromHeaders(
    headers: Headers,
    secret?: string
): string | undefined {
    const cookieHeader = headers.get('cookie');
    if (!cookieHeader) return undefined;

    const match = cookieHeader.match(/(?:^|;\s*)(?:__Secure-)?better-auth\.session[-_]token=([^;]+)/);
    return verifyAndHashSignedSessionCookie(match?.[1], secret);
}

interface CachedSessionLike {
    user?: { id?: unknown };
    session?: { expiresAt?: unknown };
    response?: CachedSessionLike;
}

function unwrapSessionContainer(value: unknown): CachedSessionLike | null {
    if (!value || typeof value !== 'object') return null;
    const obj = value as CachedSessionLike;
    if ('response' in obj && obj.response && typeof obj.response === 'object') {
        return obj.response;
    }
    return obj;
}

export function extractSessionExpiresAtMs(value: unknown): number | null {
    const container = unwrapSessionContainer(value);
    if (!container) return null;

    const sessionObj = container.session;
    if (!sessionObj || typeof sessionObj !== 'object') return null;

    const rawExpires = sessionObj.expiresAt;
    if (rawExpires instanceof Date) {
        const ms = rawExpires.getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    if (typeof rawExpires === 'string' || typeof rawExpires === 'number') {
        const ms = new Date(rawExpires).getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    return null;
}

export function extractCachedSessionUserId(value: unknown): string | undefined {
    const container = unwrapSessionContainer(value);
    if (!container) return undefined;
    const user = container.user;
    if (!user || typeof user !== 'object') return undefined;
    const id = user.id;
    return typeof id === 'string' && id.trim().length > 0 ? id : undefined;
}

export function isCachedSessionValid(value: unknown, nowMs: number = Date.now()): boolean {
    if (!extractCachedSessionUserId(value)) return false;
    const expiresAtMs = extractSessionExpiresAtMs(value);
    if (expiresAtMs === null) return false;
    return expiresAtMs > nowMs;
}

export function computeSessionCacheTtlSeconds(
    value: unknown,
    maxTtlSeconds: number = SESSION_CACHE_MAX_TTL_SECONDS,
    nowMs: number = Date.now()
): number {
    const expiresAtMs = extractSessionExpiresAtMs(value);
    if (expiresAtMs === null || expiresAtMs <= nowMs) return 0;
    const remainingSeconds = Math.floor((expiresAtMs - nowMs) / 1000);
    if (remainingSeconds <= 0) return 0;
    return Math.min(maxTtlSeconds, remainingSeconds);
}

export function extractHeadersSafely(ctx: unknown): Headers | null {
    if (!ctx || typeof ctx !== 'object') {
        return null;
    }

    try {
        if ('request' in ctx && ctx.request && typeof ctx.request === 'object' && 'headers' in ctx.request) {
            const h = (ctx.request as { headers?: unknown }).headers;
            if (h instanceof Headers) return h;
            if (h && typeof h === 'object') return new Headers(h as Record<string, string>);
        }

        if ('headers' in ctx && (ctx as { headers?: unknown }).headers) {
            const h = (ctx as { headers?: unknown }).headers;
            if (h instanceof Headers) return h;
            if (h && typeof h === 'object') return new Headers(h as Record<string, string>);
        }

        if ('req' in ctx && ctx.req && typeof ctx.req === 'object' && 'headers' in ctx.req) {
            const h = (ctx.req as { headers?: unknown }).headers;
            if (h instanceof Headers) return h;
            if (h && typeof h === 'object') return new Headers(h as Record<string, string>);
        }
    } catch (error: unknown) {
        safeConsoleError('[utils.ts][extractHeadersSafely] Error:', error);
    }

    return null;
}
