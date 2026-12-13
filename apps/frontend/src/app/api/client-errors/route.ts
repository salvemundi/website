import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { buildFingerprint, type LogImpersonator, type LogSeverity, type LogStream } from '@salvemundi/logging';
import { isChunkLoadError, isIgnorableClientError } from '@/lib/utils/client-error-reporting';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { dispatchServerTelemetryEvent, isErrorTelemetryEnabled } from '@/server/utils/error-telemetry';
import { logInternalError } from '@/server/utils/logger';
import { rateLimit } from '@/server/utils/ratelimit';

const MAX_BODY_BYTES = 32_768;
const RATE_LIMIT_MAX_REQUESTS = 20;
const GLOBAL_RATE_LIMIT_MAX_REQUESTS = 120;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const FALLBACK_WINDOW_MS = 60_000;
const FALLBACK_MAX_BUCKETS = 1000;

const UUID_SEGMENT_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_REGEX = /^\d+$/;

const ClientErrorPayloadSchema = z.object({
    source: z.enum(['error-boundary', 'window-error', 'unhandled-rejection', 'console-error']),
    name: z.string().trim().min(1).max(120).optional(),
    message: z.string().trim().min(1).max(1000),
    stack: z.string().max(4000).nullable().optional(),
    digest: z.string().trim().max(120).nullable().optional(),
    pathname: z.string().trim().min(1).max(500),
    queryKeys: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
    referrer: z.string().trim().max(500).nullable().optional(),
    filename: z.string().trim().max(500).nullable().optional(),
    lineno: z.number().int().min(0).max(10_000_000).nullable().optional(),
    colno: z.number().int().min(0).max(10_000_000).nullable().optional(),
    autoReloaded: z.boolean().optional(),
});

interface FallbackBucket {
    count: number;
    resetAt: number;
}

const memoryFallbackBuckets = new Map<string, FallbackBucket>();
let globalMemoryBucket: FallbackBucket | null = null;

function extractFallbackIp(request: NextRequest): string {
    const trusted = request.headers.get('x-trusted-ip');
    if (trusted && trusted !== 'unknown') {
        return trusted;
    }
    const cf = request.headers.get('cf-connecting-ip');
    if (cf) {
        return cf;
    }
    const xReal = request.headers.get('x-real-ip');
    if (xReal) {
        return xReal;
    }
    const xForwarded = request.headers.get('x-forwarded-for');
    if (xForwarded) {
        return xForwarded.split(',')[0]?.trim() || 'unknown';
    }
    return 'unknown';
}

function checkMemoryRateLimit(ip: string): { success: boolean; reset: number } {
    const now = Date.now();
    if (memoryFallbackBuckets.size >= FALLBACK_MAX_BUCKETS) {
        for (const [key, bucket] of memoryFallbackBuckets) {
            if (bucket.resetAt <= now) {
                memoryFallbackBuckets.delete(key);
            }
        }
        if (memoryFallbackBuckets.size >= FALLBACK_MAX_BUCKETS) {
            const oldestKey = memoryFallbackBuckets.keys().next().value;
            if (oldestKey !== undefined) {
                memoryFallbackBuckets.delete(oldestKey);
            }
        }
    }

    const existing = memoryFallbackBuckets.get(ip);
    if (!existing || existing.resetAt <= now) {
        memoryFallbackBuckets.set(ip, { count: 1, resetAt: now + FALLBACK_WINDOW_MS });
        return { success: true, reset: RATE_LIMIT_WINDOW_SECONDS };
    }

    existing.count += 1;
    const remainingSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return {
        success: existing.count <= RATE_LIMIT_MAX_REQUESTS,
        reset: remainingSec,
    };
}

function checkGlobalMemoryRateLimit(): { success: boolean; reset: number } {
    const now = Date.now();
    if (!globalMemoryBucket || globalMemoryBucket.resetAt <= now) {
        globalMemoryBucket = { count: 1, resetAt: now + FALLBACK_WINDOW_MS };
        return { success: true, reset: RATE_LIMIT_WINDOW_SECONDS };
    }
    globalMemoryBucket.count += 1;
    const remainingSec = Math.max(1, Math.ceil((globalMemoryBucket.resetAt - now) / 1000));
    return {
        success: globalMemoryBucket.count <= GLOBAL_RATE_LIMIT_MAX_REQUESTS,
        reset: remainingSec,
    };
}

async function checkClientErrorRateLimit(request: NextRequest): Promise<{ success: boolean; reset: number }> {
    const globalResult = checkGlobalMemoryRateLimit();
    if (!globalResult.success) {
        return globalResult;
    }

    try {
        const result = await rateLimit('client-errors', RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_SECONDS);
        return { success: result.success, reset: Math.max(1, result.reset) };
    } catch {
        return checkMemoryRateLimit(extractFallbackIp(request));
    }
}

function sanitizePathname(rawPathname: string): string {
    const withoutHash = rawPathname.split('#')[0] ?? '/';
    const withoutQuery = (withoutHash.split('?')[0] ?? '/').trim();
    const withLeadingSlash = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
    const collapsed = withLeadingSlash.replace(/\/{2,}/g, '/');
    if (collapsed.length > 1 && collapsed.endsWith('/')) {
        return collapsed.slice(0, -1).slice(0, 255);
    }
    return collapsed.slice(0, 255) || '/';
}

function normalizeRouteForGrouping(pathname: string): string {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 0) {
        return '/';
    }
    const normalized = segments.map((segment) => {
        if (UUID_SEGMENT_REGEX.test(segment) || NUMERIC_SEGMENT_REGEX.test(segment)) {
            return ':id';
        }
        return segment.toLowerCase();
    });
    return `/${normalized.join('/')}`.slice(0, 255);
}

function stripUrlToOriginAndPath(rawUrl: string | null | undefined, origin: string): string | null {
    if (!rawUrl) {
        return null;
    }
    try {
        const parsed = new URL(rawUrl, origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        parsed.username = '';
        parsed.password = '';
        parsed.search = '';
        parsed.hash = '';
        if (parsed.origin === origin) {
            return parsed.pathname.slice(0, 500);
        }
        return `${parsed.origin}${parsed.pathname}`.slice(0, 500);
    } catch {
        return null;
    }
}

function summarizeUserAgent(rawUa: string | null): string | null {
    if (!rawUa) {
        return null;
    }
    const ua = rawUa.slice(0, 300);
    const browser = ua.includes('Edg/')
        ? 'Edge'
        : ua.includes('Firefox/')
          ? 'Firefox'
          : ua.includes('Chrome/') && !ua.includes('Chromium/')
            ? 'Chrome'
            : ua.includes('Safari/') && !ua.includes('Chrome/')
              ? 'Safari'
              : 'Browser';

    const os = ua.includes('iPhone') || ua.includes('iPad')
        ? 'iOS'
        : ua.includes('Android')
          ? 'Android'
          : ua.includes('Windows')
            ? 'Windows'
            : ua.includes('Mac OS X')
              ? 'macOS'
              : ua.includes('Linux')
                ? 'Linux'
                : 'Onbekend OS';

    return `${browser} (${os})`;
}

function resolveRequestOrigin(request: NextRequest): string {
    const publicUrl = process.env.PUBLIC_URL?.trim();
    if (publicUrl) {
        try {
            return new URL(publicUrl).origin;
        } catch {
            // Fall through to forwarded headers
        }
    }

    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    if (forwardedHost) {
        const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
        try {
            return new URL(`${proto}://${forwardedHost}`).origin;
        } catch {
            // Fall through to host header
        }
    }

    const host = request.headers.get('host')?.split(',')[0]?.trim();
    if (host && !host.startsWith('0.0.0.0')) {
        const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
        const proto =
            request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
            (isLocal ? 'http' : 'https');
        try {
            return new URL(`${proto}://${host}`).origin;
        } catch {
            // Fall through to nextUrl.origin
        }
    }

    return request.nextUrl.origin;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
    const origin = resolveRequestOrigin(request);

    const secFetchSite = request.headers.get('sec-fetch-site');
    if (secFetchSite === 'cross-site') {
        return NextResponse.json({ ok: false, error: 'Cross-site requests niet toegestaan.' }, { status: 403 });
    }

    const requestOrigin = request.headers.get('origin');
    if (requestOrigin && requestOrigin !== origin) {
        return NextResponse.json({ ok: false, error: 'Ongeldige herkomst.' }, { status: 403 });
    }

    if (!requestOrigin) {
        const refererHeader = request.headers.get('referer');
        if (refererHeader) {
            try {
                if (new URL(refererHeader).origin !== origin) {
                    return NextResponse.json({ ok: false, error: 'Ongeldige herkomst.' }, { status: 403 });
                }
            } catch {
                return NextResponse.json({ ok: false, error: 'Ongeldige herkomst.' }, { status: 403 });
            }
        }
    }

    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        return NextResponse.json({ ok: false, error: 'Payload te groot.' }, { status: 413 });
    }

    const limitResult = await checkClientErrorRateLimit(request);
    if (!limitResult.success) {
        return NextResponse.json(
            { ok: false, error: 'Te veel foutmeldingen vanaf dit IP-adres.' },
            {
                status: 429,
                headers: { 'Retry-After': String(limitResult.reset) },
            }
        );
    }

    let rawText = '';
    try {
        rawText = await request.text();
    } catch {
        return NextResponse.json({ ok: false, error: 'Kon verzoek niet lezen.' }, { status: 400 });
    }

    if (!rawText || Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
        return NextResponse.json(
            { ok: false, error: rawText ? 'Payload te groot.' : 'Leeg verzoek.' },
            { status: rawText ? 413 : 400 }
        );
    }

    let rawJson: unknown;
    try {
        rawJson = JSON.parse(rawText);
    } catch {
        return NextResponse.json({ ok: false, error: 'Ongeldige JSON.' }, { status: 400 });
    }

    const parsed = ClientErrorPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
        return NextResponse.json({ ok: false, error: 'Ongeldige foutmelding.' }, { status: 400 });
    }

    const data = parsed.data;
    const errorName = data.name || 'Error';

    if (
        isIgnorableClientError({
            message: data.message,
            name: errorName,
            digest: data.digest,
            filename: data.filename,
            stack: data.stack,
            source: data.source,
            appOrigin: origin,
        })
    ) {
        return new NextResponse(null, { status: 204 });
    }

    if (!isErrorTelemetryEnabled()) {
        return new NextResponse(null, { status: 204 });
    }

    try {
        const cleanPathname = sanitizePathname(data.pathname);
        const normalizedRoute = normalizeRouteForGrouping(cleanPathname);
        const chunkFailure = isChunkLoadError({ name: errorName, message: data.message, stack: data.stack });
        if (chunkFailure && data.autoReloaded) {
            return new NextResponse(null, { status: 204 });
        }

        const action = chunkFailure
            ? 'frontend.client_error.chunk_load'
            : data.source === 'error-boundary'
              ? 'frontend.client_error.boundary'
              : data.source === 'unhandled-rejection'
                ? 'frontend.client_error.unhandled_rejection'
                : data.source === 'console-error'
                  ? 'frontend.client_error.console_error'
                  : 'frontend.client_error.runtime';

        const legacyType = chunkFailure
            ? 'client_chunk_load_error'
            : data.source === 'error-boundary'
              ? 'client_error_boundary'
              : data.source === 'unhandled-rejection'
                ? 'client_unhandled_rejection'
                : data.source === 'console-error'
                  ? 'client_console_error'
                  : 'client_runtime_error';

        const stream: LogStream = data.source === 'console-error' && !chunkFailure ? 'telemetry' : 'alert';
        const severity: LogSeverity = chunkFailure && data.autoReloaded ? 'warning' : 'error';

        const shortMessage = data.message.length > 140 ? `${data.message.slice(0, 140)}…` : data.message;
        const summary = chunkFailure
            ? `Chunk kon niet geladen worden op ${cleanPathname}${data.autoReloaded ? ' (automatisch herladen)' : ''}`
            : `Client-fout op ${cleanPathname}: ${shortMessage}`;

        const fingerprintMessage = chunkFailure
            ? 'chunk_load_error'
            : `${errorName}: ${data.message}`;

        const fingerprint = buildFingerprint({
            action,
            domain: 'frontend',
            resourceType: 'route',
            resourceId: normalizedRoute,
            message: fingerprintMessage,
        });

        const session = await getEnrichedSession().catch(() => null);
        const user = session?.user;
        const actorId = user?.id ?? null;
        const actorLabel = user
            ? `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || 'Ingelogde gebruiker'
            : 'Bezoeker (niet ingelogd)';

        const impersonatedBy: LogImpersonator | null = session?.impersonatedBy
            ? {
                  id: session.impersonatedBy.id,
                  label: session.impersonatedBy.name,
              }
            : null;

        const rawUserAgent = request.headers.get('user-agent');
        const browserSummary = summarizeUserAgent(rawUserAgent);

        const cleanReferrer = stripUrlToOriginAndPath(data.referrer, origin);
        const cleanFilename = stripUrlToOriginAndPath(data.filename, origin);

        const metadata: { [key: string]: unknown } = {
            source: data.source,
            pathname: cleanPathname,
            normalized_route: normalizedRoute,
            error_name: errorName,
            error_message: data.message,
            auto_reloaded: Boolean(data.autoReloaded),
            ...(data.digest ? { digest: data.digest } : {}),
            ...(data.queryKeys && data.queryKeys.length > 0 ? { query_keys: data.queryKeys } : {}),
            ...(cleanReferrer ? { referrer: cleanReferrer } : {}),
            ...(cleanFilename ? { filename: cleanFilename } : {}),
            ...(data.lineno !== null && data.lineno !== undefined ? { lineno: data.lineno } : {}),
            ...(data.colno !== null && data.colno !== undefined ? { colno: data.colno } : {}),
            ...(browserSummary ? { browser: browserSummary } : {}),
            ...(rawUserAgent ? { user_agent: rawUserAgent.slice(0, 300) } : {}),
            ...(data.stack ? { stack: data.stack.slice(0, 3000) } : {}),
        };

        await dispatchServerTelemetryEvent(
            {
                action,
                legacyType,
                stream,
                domain: 'frontend',
                severity,
                outcome: 'failure',
                actorType: 'user',
                actorId,
                actorLabel,
                impersonatedBy,
                resourceType: 'route',
                resourceId: normalizedRoute,
                resourceLabel: cleanPathname,
                summary,
                errorMessage: `${errorName}: ${data.message}`,
                fingerprint,
                metadata,
            },
            { skipDedupe: true }
        );

        return new NextResponse(null, { status: 204 });
    } catch (error: unknown) {
        logInternalError('[api/client-errors][POST] Failed to record client error', error);
        return NextResponse.json({ ok: false, error: 'Verwerken mislukt.' }, { status: 500 });
    }
}
