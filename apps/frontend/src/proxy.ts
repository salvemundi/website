import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { PUBLIC_ROUTES } from '@/lib/config/routes';
import { getDisabledRoutes } from '@/lib/config/feature-flags';
import { safeConsoleError } from '@/shared/lib/logger';
import { applySecurityHeaders, generateCspNonce } from '@/server/security/security-headers';
import { extractTrustedClientIp, resolveTrustedOrigin } from '@/server/security/client-ip';
import { timingSafeCompare } from '@salvemundi/validations/security';
import { sessionService } from '@/server/security/SessionService';
import { mobileEnabled } from '@/server/mobile/policy';

// Strictly session-independent public routes where SSR HTML contains zero user-specific data
// (any auth UI in header/footer/hero hydrates client-side via useAuth()).
const CACHEABLE_PUBLIC_EXACT_PATHS = new Set<string>([
    '/',
    '/commissies',
    '/commissies/bestuur',
    '/commissies/oud-besturen',
    '/safe-havens',
    '/qr-generator',
]);

function isCacheablePublicPath(pathname: string): boolean {
    if (pathname.includes('/opengraph-image') || pathname.includes('/twitter-image')) {
        return false;
    }
    if (CACHEABLE_PUBLIC_EXACT_PATHS.has(pathname)) {
        return true;
    }
    return pathname.startsWith('/commissies/');
}

function hasSessionOrPersonalizationCookie(request: NextRequest): boolean {
    for (const cookie of request.cookies.getAll()) {
        const name = cookie.name.toLowerCase();
        if (
            name.includes('better-auth') ||
            name.includes('impersonat') ||
            name === 'activities_view_mode' ||
            name === 'activities_show_past'
        ) {
            return true;
        }
    }
    return false;
}

function getPublicCdnCacheControl(pathname: string): string {
    if (pathname === '/commissies' || pathname.startsWith('/commissies/') || pathname === '/safe-havens') {
        return 'public, max-age=300, stale-while-revalidate=600';
    }
    return 'public, max-age=60, stale-while-revalidate=300';
}

const CORRELATION_ID_HEADER = 'x-correlation-id';
const CORRELATION_ID_REGEX = /^[a-zA-Z0-9._:-]{1,128}$/;

function resolveProxyCorrelationId(raw: string | null): string {
    const trimmed = raw?.trim();
    if (trimmed && CORRELATION_ID_REGEX.test(trimmed)) {
        return trimmed;
    }
    return crypto.randomUUID();
}

function appendSetCookies(response: NextResponse, setCookieHeaders: readonly string[]): NextResponse {
    for (const cookieHeader of setCookieHeaders) {
        response.headers.append('set-cookie', cookieHeader);
    }
    return response;
}

async function proxy(request: NextRequest): Promise<NextResponse> {
    const { pathname, origin } = request.nextUrl;
    const isPrefetch =
        request.headers.get('x-next-prefetch') === '1' ||
        request.headers.get('purpose') === 'prefetch' ||
        request.headers.get('sec-purpose') === 'prefetch' ||
        request.headers.has('next-router-prefetch') ||
        request.headers.has('next-router-segment-prefetch');
    const isDataRequest = pathname.includes('/_next/data/');
    const isRscRequest =
        request.headers.has('x-next-rsc') ||
        request.headers.has('rsc') ||
        request.headers.has('next-router-state-tree');
    const isOgRoute = pathname.includes('/opengraph-image') || pathname.includes('/twitter-image');

    const isCacheableAnonymousPublic =
        (request.method === 'GET' || request.method === 'HEAD') &&
        request.nextUrl.search === '' &&
        !isPrefetch &&
        !isDataRequest &&
        !isRscRequest &&
        isCacheablePublicPath(pathname) &&
        !hasSessionOrPersonalizationCookie(request);

    const nonce = isCacheableAnonymousPublic ? undefined : generateCspNonce();
    const correlationId = resolveProxyCorrelationId(request.headers.get(CORRELATION_ID_HEADER));

    const withSecurity = (res: NextResponse): NextResponse => {
        applySecurityHeaders(res, { nonce, origin });
        res.headers.set(CORRELATION_ID_HEADER, correlationId);
        if (isCacheableAnonymousPublic) {
            const cdnCacheControl = getPublicCdnCacheControl(pathname);
            res.headers.set('CDN-Cache-Control', cdnCacheControl);
            res.headers.set('Cloudflare-CDN-Cache-Control', cdnCacheControl);
        } else if (!isOgRoute) {
            res.headers.set('CDN-Cache-Control', 'no-store');
            res.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
        }
        return res;
    };

    const clientIp = extractTrustedClientIp(request.headers);

    const nextWithNonce = (forceForward = false): NextResponse => {
        const requestHeaders = new Headers(request.headers);

        // Always strip client-supplied x-trusted-ip before optionally re-injecting a proxy-verified IP.
        requestHeaders.delete('x-trusted-ip');
        if (clientIp !== 'unknown') {
            requestHeaders.set('x-trusted-ip', clientIp);
        }
        requestHeaders.set(CORRELATION_ID_HEADER, correlationId);

        if (nonce) {
            requestHeaders.set('x-nonce', nonce);
        } else {
            requestHeaders.delete('x-nonce');
        }

        if (!forceForward && isPrefetch) {
            return withSecurity(NextResponse.next());
        }

        try {
            return withSecurity(NextResponse.next({
                request: { headers: requestHeaders }
            }));
        } catch (error) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[proxy.ts][proxy] ', `Failed to inject request headers: ${typedError.message}`);
            return withSecurity(NextResponse.next());
        }
    };

    const publicUrl = resolveTrustedOrigin(request.headers, origin);
    const internalToken = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

    if (internalToken && timingSafeCompare(`Bearer ${internalToken}`, request.headers.get('authorization'))) {
        return nextWithNonce();
    }

    if (pathname === '/api/mobile/v1' || pathname.startsWith('/api/mobile/v1/') || pathname === '/.well-known/apple-app-site-association') {
        if (!mobileEnabled()) {
            return withSecurity(NextResponse.json({ error: { code: 'not_found', message: 'Niet gevonden.' } }, { status: 404 }));
        }
        return nextWithNonce(true);
    }

    if (pathname === '/api/finance/webhook/mollie') {
        return nextWithNonce();
    }

    if (pathname === '/api/client-errors' || pathname.startsWith('/api/auth/')) {
        return nextWithNonce(true);
    }

    const disabledRoutes = await getDisabledRoutes();
    if (disabledRoutes.some(r => pathname === r || pathname.startsWith(`${r}/`))) {
        return withSecurity(NextResponse.rewrite(new URL('/404', request.url)));
    }

    const isPublic = PUBLIC_ROUTES.some(r => pathname === r || pathname.startsWith(`${r}/`));
    if (!isPublic) {
        try {
            const { hasSession, setCookieHeaders } = await sessionService.resolveProxySession(request, {
                clientIp,
                publicUrl
            });

            if (hasSession) {
                if (request.nextUrl.searchParams.has('needLogin')) {
                    const cleanUrl = new URL(request.url);
                    cleanUrl.searchParams.delete('needLogin');
                    cleanUrl.searchParams.delete('callbackURL');
                    return withSecurity(appendSetCookies(NextResponse.redirect(cleanUrl), setCookieHeaders));
                }
                return appendSetCookies(nextWithNonce(), setCookieHeaders);
            }

            const callbackUrl = encodeURIComponent(pathname + request.nextUrl.search);
            const authRedirectUrl = new URL(`/?needLogin=true&callbackURL=${callbackUrl}`, publicUrl);
            return withSecurity(NextResponse.redirect(authRedirectUrl));
        } catch (error) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[proxy.ts][proxy] ', `Critical error during auth check: ${typedError.message}`);
            return withSecurity(NextResponse.rewrite(new URL('/404', request.url)));
        }
    }

    return nextWithNonce();
}

export const config = {
    matcher: ['/((?!_next/static|_next/image|fonts|map|img|audio|favicon.ico|robots.txt|sw.js|manifest.webmanifest|api/assets).*)']
};

export { proxy };
