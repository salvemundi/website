export type TrustedProxyMode = 'cloudflare' | 'nginx' | 'none';

const IPV6_REGEX = /^[0-9a-fA-F:]+$/;

function isValidIpv4(value: string): boolean {
    const parts = value.split('.');
    if (parts.length !== 4) return false;
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return false;
        const n = Number.parseInt(part, 10);
        if (n < 0 || n > 255) return false;
    }
    return true;
}

export function isValidIpAddress(value: string | null | undefined): value is string {
    if (!value) return false;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 45) return false;
    if (isValidIpv4(trimmed)) return true;
    return trimmed.includes(':') && IPV6_REGEX.test(trimmed);
}

export function getTrustedProxyMode(raw?: string): TrustedProxyMode {
    const normalized = (raw ?? process.env.TRUSTED_PROXY_MODE ?? '').trim().toLowerCase();
    if (normalized === 'cloudflare' || normalized === 'nginx' || normalized === 'none') {
        return normalized;
    }
    if (raw === undefined && process.env.TRUST_PROXY?.trim().toLowerCase() === 'true') {
        return 'nginx';
    }
    return 'none';
}

function extractRightmostValidIp(headerValue: string | null): string | null {
    if (!headerValue) return null;
    const parts = headerValue.split(',');
    for (let i = parts.length - 1; i >= 0; i -= 1) {
        const candidate = parts.at(i)?.trim();
        if (isValidIpAddress(candidate)) {
            return candidate;
        }
    }
    return null;
}

/**
 * Extracts the client IP strictly according to `TRUSTED_PROXY_MODE` without trusting
 * client-forged `x-trusted-ip` or leftmost `x-forwarded-for` values.
 * Fails safe to `'unknown'` when `TRUSTED_PROXY_MODE` is `'none'` (default).
 */
export function extractTrustedClientIp(
    headers: Headers,
    mode: TrustedProxyMode = getTrustedProxyMode()
): string {
    if (mode === 'cloudflare') {
        const cfIp = headers.get('cf-connecting-ip')?.trim();
        if (isValidIpAddress(cfIp)) return cfIp;

        const realIp = headers.get('x-real-ip')?.trim();
        if (isValidIpAddress(realIp)) return realIp;

        return 'unknown';
    }

    if (mode === 'nginx') {
        const realIp = headers.get('x-real-ip')?.trim();
        if (isValidIpAddress(realIp)) return realIp;

        const rightmost = extractRightmostValidIp(headers.get('x-forwarded-for'));
        if (rightmost) return rightmost;

        return 'unknown';
    }

    return 'unknown';
}

/**
 * Resolves the client IP inside Server Actions / Route Handlers.
 * Prefers `x-trusted-ip` (which `proxy.ts` strips from incoming requests and re-injects),
 * then falls back to `extractTrustedClientIp`.
 */
export function resolveClientIpFromHeaders(
    headers: Headers,
    mode: TrustedProxyMode = getTrustedProxyMode()
): string {
    const trusted = headers.get('x-trusted-ip')?.trim();
    if (isValidIpAddress(trusted)) {
        return trusted;
    }
    return extractTrustedClientIp(headers, mode);
}

function getAllowedHosts(): Set<string> {
    const hosts = new Set<string>();
    const candidates = [
        process.env.PUBLIC_URL,
        process.env.BETTER_AUTH_URL,
        ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(',') ?? []),
    ];

    for (const raw of candidates) {
        const trimmed = raw?.trim();
        if (!trimmed) continue;
        try {
            hosts.add(new URL(trimmed).host.toLowerCase());
        } catch {
            hosts.add(trimmed.toLowerCase());
        }
    }

    return hosts;
}

function isLocalDevHost(host: string): boolean {
    const lower = host.toLowerCase();
    return (
        lower === 'localhost' ||
        lower.startsWith('localhost:') ||
        lower === '127.0.0.1' ||
        lower.startsWith('127.0.0.1:')
    );
}

function sanitizeHostHeader(raw: string | null): string | null {
    if (!raw) return null;
    const first = raw.split(',').at(0)?.trim();
    if (!first || /[\s/\\@?#]/.test(first)) return null;
    return first;
}

/**
 * Resolves a safe public-facing origin without allowing arbitrary Host / X-Forwarded-Host poisoning.
 * Prefers `PUBLIC_URL`, then validates proxy/Host headers against `BETTER_AUTH_TRUSTED_ORIGINS` / `BETTER_AUTH_URL`.
 */
export function resolveTrustedOrigin(
    headers: Headers,
    fallbackOrigin?: string,
    mode: TrustedProxyMode = getTrustedProxyMode()
): string {
    const configuredPublicUrl = process.env.PUBLIC_URL?.trim().replace(/\/$/, '');
    if (configuredPublicUrl) {
        return configuredPublicUrl;
    }

    const allowedHosts = getAllowedHosts();
    const isAllowedHost = (host: string): boolean => {
        const lower = host.toLowerCase();
        if (allowedHosts.has(lower)) return true;
        return process.env.NODE_ENV !== 'production' && isLocalDevHost(lower);
    };

    const rawProto = headers.get('x-forwarded-proto')?.split(',').at(0)?.trim().toLowerCase();
    const safeProto = rawProto === 'http' || rawProto === 'https' ? rawProto : null;

    if (mode !== 'none') {
        const forwardedHost = sanitizeHostHeader(headers.get('x-forwarded-host'));
        if (forwardedHost && isAllowedHost(forwardedHost)) {
            const proto = safeProto ?? (isLocalDevHost(forwardedHost) ? 'http' : 'https');
            return `${proto}://${forwardedHost}`;
        }
    }

    const host = sanitizeHostHeader(headers.get('host'));
    if (host && isAllowedHost(host)) {
        const proto = safeProto ?? (isLocalDevHost(host) ? 'http' : 'https');
        return `${proto}://${host}`;
    }

    const authUrl = process.env.BETTER_AUTH_URL?.trim().replace(/\/$/, '');
    if (authUrl) return authUrl;

    return fallbackOrigin ? fallbackOrigin.replace(/\/$/, '') : '';
}
