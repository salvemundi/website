import { safeConsoleError } from '@/server/utils/logger';

export function normalizeSessionToken(rawToken: string | undefined | null): string | undefined {
    if (!rawToken) return undefined;
    const trimmed = rawToken.trim();
    if (!trimmed) return undefined;
    const dotIndex = trimmed.indexOf('.');
    const bare = dotIndex === -1 ? trimmed : trimmed.slice(0, dotIndex);
    return bare || undefined;
}

export function extractSessionTokenFromHeaders(headers: Headers): string | undefined {
    const authHeader = headers.get('authorization');
    if (authHeader) {
        const bearerToken = authHeader.split(' ')[1];
        const normalized = normalizeSessionToken(bearerToken);
        if (normalized) return normalized;
    }

    const cookieHeader = headers.get('cookie');
    if (!cookieHeader) return undefined;

    const match = cookieHeader.match(/(?:^|;\s*)(?:__Secure-)?better-auth\.session[-_]token=([^;]+)/);
    return normalizeSessionToken(match?.[1]);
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