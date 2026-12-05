export type ClientErrorSource =
    | 'error-boundary'
    | 'window-error'
    | 'unhandled-rejection';

export interface ReportClientErrorInput {
    source: ClientErrorSource;
    error?: unknown;
    message?: string;
    name?: string;
    stack?: string | null;
    digest?: string | null;
    filename?: string | null;
    lineno?: number | null;
    colno?: number | null;
    pathname?: string;
    autoReloaded?: boolean;
}

interface ExtractedErrorDetails {
    name: string;
    message: string;
    stack: string | null;
    digest: string | null;
}

const CHUNK_RELOAD_STORAGE_KEY = 'sm_chunk_reload_guard';
const CHUNK_RELOAD_COOLDOWN_MS = 60_000;
const CHUNK_RELOAD_DELAY_MS = 650;
const DEDUPE_WINDOW_MS = 30_000;
const MAX_REPORTS_PER_PAGE = 25;

const EXTENSION_PREFIXES = [
    'chrome-extension://',
    'moz-extension://',
    'safari-extension://',
    'safari-web-extension://',
    'edge-extension://',
] as const;

const recentReportTimestamps = new Map<string, number>();
let totalReportsSent = 0;
let reloadScheduled = false;

function truncateText(value: string | null | undefined, maxLength: number): string | null {
    if (!value) {
        return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }
    return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

interface ErrorCandidate {
    name?: unknown;
    message?: unknown;
    stack?: unknown;
    digest?: unknown;
}

interface ReloadGuardRecord {
    pathname?: unknown;
    ts?: unknown;
}

function extractErrorDetails(error: unknown): ExtractedErrorDetails {
    if (error instanceof Error) {
        const maybeDigest = (error as ErrorCandidate).digest;
        return {
            name: error.name || 'Error',
            message: error.message || error.name || 'Unknown client error',
            stack: typeof error.stack === 'string' ? error.stack : null,
            digest: typeof maybeDigest === 'string' ? maybeDigest : null,
        };
    }

    if (typeof error === 'string') {
        return {
            name: 'Error',
            message: error,
            stack: null,
            digest: null,
        };
    }

    if (typeof error === 'object' && error !== null) {
        const candidate = error as ErrorCandidate;
        const rawName = candidate.name;
        const rawMessage = candidate.message;
        const rawStack = candidate.stack;
        const rawDigest = candidate.digest;

        const message =
            typeof rawMessage === 'string' && rawMessage.trim().length > 0
                ? rawMessage
                : 'Unhandled non-Error rejection';

        return {
            name: typeof rawName === 'string' && rawName.trim().length > 0 ? rawName : 'Error',
            message,
            stack: typeof rawStack === 'string' ? rawStack : null,
            digest: typeof rawDigest === 'string' ? rawDigest : null,
        };
    }

    return {
        name: 'Error',
        message: error === undefined || error === null ? 'Unknown client error' : String(error),
        stack: null,
        digest: null,
    };
}

/**
 * Strips all query parameter values and URL fragments structurally so tokens,
 * OAuth codes, or PII in URLs can never leak regardless of parameter naming.
 */
function stripUrlQueryAndHash(rawUrl: string | null | undefined, maxLength: number): string | null {
    if (!rawUrl) {
        return null;
    }
    const trimmed = rawUrl.trim();
    if (!trimmed) {
        return null;
    }

    const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    try {
        const parsed = new URL(trimmed, baseOrigin);
        parsed.search = '';
        parsed.hash = '';
        if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
            return truncateText(parsed.pathname, maxLength);
        }
        return truncateText(`${parsed.origin}${parsed.pathname}`, maxLength);
    } catch {
        const withoutHash = trimmed.split('#')[0] ?? '';
        const withoutQuery = withoutHash.split('?')[0] ?? '';
        return truncateText(withoutQuery, maxLength);
    }
}

function extractQueryParamNames(rawHref: string | null | undefined): string[] {
    if (!rawHref || typeof window === 'undefined') {
        return [];
    }
    try {
        const parsed = new URL(rawHref, window.location.origin);
        const names = new Set<string>();
        for (const key of parsed.searchParams.keys()) {
            const cleanKey = truncateText(key, 64);
            if (cleanKey) {
                names.add(cleanKey);
            }
            if (names.size >= 20) {
                break;
            }
        }
        return Array.from(names);
    } catch {
        return [];
    }
}

export function isChunkLoadError(errorOrMessage: unknown, filename?: string | null): boolean {
    const details = extractErrorDetails(errorOrMessage);
    const lowerName = details.name.toLowerCase();
    const lowerMessage = details.message.toLowerCase();
    const lowerFilename = (filename ?? '').toLowerCase();

    if (lowerName === 'chunkloaderror') {
        return true;
    }

    if (
        lowerMessage.includes('failed to load chunk') ||
        lowerMessage.includes('loading chunk ') ||
        lowerMessage.includes('loading css chunk') ||
        lowerMessage.includes('failed to fetch dynamically imported module') ||
        lowerMessage.includes('importing a module script failed') ||
        lowerMessage.includes('error loading dynamically imported module')
    ) {
        return true;
    }

    if (lowerFilename.includes('/_next/static/chunks/')) {
        return true;
    }

    return (
        lowerName === 'syntaxerror' &&
        lowerMessage.includes("unexpected token '<'") &&
        (details.stack?.toLowerCase().includes('/_next/static/chunks/') ?? false)
    );
}

export function isIgnorableClientError(input: {
    message: string;
    name?: string | null;
    digest?: string | null;
    filename?: string | null;
    stack?: string | null;
}): boolean {
    const lowerMessage = input.message.trim().toLowerCase();
    const lowerName = (input.name ?? '').trim().toLowerCase();
    const digest = (input.digest ?? '').trim();
    const lowerFilename = (input.filename ?? '').trim().toLowerCase();
    const lowerStack = (input.stack ?? '').trim().toLowerCase();

    if (!lowerMessage) {
        return true;
    }

    if (
        digest.startsWith('NEXT_REDIRECT') ||
        digest.startsWith('NEXT_NOT_FOUND') ||
        digest === 'DYNAMIC_SERVER_USAGE' ||
        lowerMessage === 'next_redirect' ||
        lowerMessage === 'next_not_found'
    ) {
        return true;
    }

    if (
        lowerMessage.includes('resizeobserver loop completed with undelivered notifications') ||
        lowerMessage.includes('resizeobserver loop limit exceeded')
    ) {
        return true;
    }

    if (
        lowerName === 'aborterror' ||
        lowerMessage === 'the user aborted a request.' ||
        lowerMessage === 'signal is aborted without reason'
    ) {
        return true;
    }

    if (lowerMessage === 'script error.' && !lowerFilename && !lowerStack) {
        return true;
    }

    if (EXTENSION_PREFIXES.some((prefix) => lowerFilename.startsWith(prefix))) {
        return true;
    }

    if (
        !lowerFilename &&
        lowerStack.length > 0 &&
        !lowerStack.includes('/_next/') &&
        EXTENSION_PREFIXES.some((prefix) => lowerStack.includes(prefix))
    ) {
        return true;
    }

    return false;
}

export function attemptChunkErrorRecovery(pathnameOverride?: string): boolean {
    if (typeof window === 'undefined') {
        return false;
    }

    if (reloadScheduled) {
        return true;
    }

    const pathname = pathnameOverride || window.location.pathname || '/';
    const now = Date.now();

    try {
        const existingRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
        if (existingRaw) {
            const parsed: unknown = JSON.parse(existingRaw);
            if (typeof parsed === 'object' && parsed !== null) {
                const guard = parsed as ReloadGuardRecord;
                const prevPath = guard.pathname;
                const prevTs = guard.ts;
                if (
                    prevPath === pathname &&
                    typeof prevTs === 'number' &&
                    Number.isFinite(prevTs) &&
                    now - prevTs < CHUNK_RELOAD_COOLDOWN_MS
                ) {
                    return false;
                }
            }
        }

        window.sessionStorage.setItem(
            CHUNK_RELOAD_STORAGE_KEY,
            JSON.stringify({ pathname, ts: now })
        );
    } catch {
        // If sessionStorage is unavailable, do not auto-reload because we cannot prevent reload loops.
        return false;
    }

    reloadScheduled = true;
    window.setTimeout(() => {
        window.location.reload();
    }, CHUNK_RELOAD_DELAY_MS);

    return true;
}

export function reportClientError(input: ReportClientErrorInput): void {
    if (typeof window === 'undefined') {
        return;
    }

    if (totalReportsSent >= MAX_REPORTS_PER_PAGE) {
        return;
    }

    const extracted = extractErrorDetails(input.error);
    const name = truncateText(input.name ?? extracted.name, 120) ?? 'Error';
    const message = truncateText(input.message ?? extracted.message, 1000);
    const stack = truncateText(input.stack ?? extracted.stack, 4000);
    const digest = truncateText(input.digest ?? extracted.digest, 120);
    const filename = stripUrlQueryAndHash(input.filename, 500);

    if (!message) {
        return;
    }

    if (isIgnorableClientError({ message, name, digest, filename, stack })) {
        return;
    }

    const rawPathname = input.pathname || window.location.pathname || '/';
    const cleanPathname = stripUrlQueryAndHash(rawPathname, 500) ?? '/';
    const pathname = cleanPathname.startsWith('/') ? cleanPathname : `/${cleanPathname}`;

    const dedupeKey = `${input.source}|${pathname}|${name}|${message.slice(0, 200)}`;
    const now = Date.now();
    const previousSentAt = recentReportTimestamps.get(dedupeKey);
    if (previousSentAt !== undefined && now - previousSentAt < DEDUPE_WINDOW_MS) {
        return;
    }

    recentReportTimestamps.set(dedupeKey, now);
    totalReportsSent += 1;

    const queryKeys = extractQueryParamNames(window.location.href);

    const payload = {
        source: input.source,
        name,
        message,
        stack,
        digest,
        pathname,
        queryKeys: queryKeys.length > 0 ? queryKeys : undefined,
        referrer: stripUrlQueryAndHash(document.referrer, 500),
        filename,
        lineno: typeof input.lineno === 'number' && Number.isFinite(input.lineno) ? Math.max(0, Math.trunc(input.lineno)) : null,
        colno: typeof input.colno === 'number' && Number.isFinite(input.colno) ? Math.max(0, Math.trunc(input.colno)) : null,
        autoReloaded: Boolean(input.autoReloaded),
    };

    try {
        void fetch('/api/client-errors', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            keepalive: true,
            credentials: 'same-origin',
        }).catch(() => undefined);
    } catch {
        // Never allow telemetry failure to disrupt error UI
    }
}
