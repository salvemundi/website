export type ClientErrorSource =
    | 'error-boundary'
    | 'window-error'
    | 'unhandled-rejection'
    | 'console-error';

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

export interface ReportableConsoleError {
    error?: unknown;
    name?: string;
    message: string;
    stack?: string | null;
}

interface ExtractedErrorDetails {
    name: string;
    message: string;
    stack: string | null;
    digest: string | null;
}

const CHUNK_RELOAD_STORAGE_KEY = 'sm_chunk_reload_guard';
const SESSION_REPORTED_KEYS_STORAGE_KEY = 'sm_client_error_keys_v1';
const CHUNK_RELOAD_COOLDOWN_MS = 60_000;
const CHUNK_RELOAD_DELAY_MS = 650;
const DEDUPE_WINDOW_MS = 30_000;
const MAX_UNIQUE_REPORTS_PER_SESSION = 10;

const EXTENSION_PREFIXES = [
    'chrome-extension://',
    'moz-extension://',
    'safari-extension://',
    'safari-web-extension://',
    'edge-extension://',
] as const;

const EXTERNAL_HTTP_URL_REGEX = /https?:\/\/[^\s)'"`]+/gi;

const recentReportTimestamps = new Map<string, number>();
const sessionReportedKeys = new Set<string>();
let reloadScheduled = false;
let isReportingClientError = false;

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

function normalizeOrigin(rawOrigin: string | null | undefined): string | null {
    if (!rawOrigin) {
        return null;
    }
    try {
        return new URL(rawOrigin).origin.toLowerCase();
    } catch {
        return null;
    }
}

function hasOwnAppFrame(stack: string | null | undefined, appOrigin: string | null): boolean {
    if (!stack) {
        return false;
    }
    const lowerStack = stack.toLowerCase();
    if (lowerStack.includes('/_next/')) {
        return true;
    }
    if (appOrigin && lowerStack.includes(appOrigin)) {
        return true;
    }
    return false;
}

function isThirdPartyOriginError(
    filename: string | null | undefined,
    stack: string | null | undefined,
    appOrigin: string | null
): boolean {
    if (!appOrigin) {
        return false;
    }

    if (filename) {
        const trimmed = filename.trim();
        if (/^https?:\/\//i.test(trimmed)) {
            const fileOrigin = normalizeOrigin(trimmed);
            if (fileOrigin && fileOrigin !== appOrigin && !hasOwnAppFrame(stack, appOrigin)) {
                return true;
            }
        }
        return false;
    }

    if (stack && !hasOwnAppFrame(stack, appOrigin)) {
        const matches = stack.match(EXTERNAL_HTTP_URL_REGEX);
        if (matches && matches.length > 0) {
            const hasOnlyExternalOrigins = matches.every((rawUrl) => {
                const urlOrigin = normalizeOrigin(rawUrl);
                return urlOrigin !== null && urlOrigin !== appOrigin;
            });
            if (hasOnlyExternalOrigins) {
                return true;
            }
        }
    }

    return false;
}

const SERVER_ACTION_NOT_FOUND_REGEX =
    /server action\s+["']?[a-f0-9]+["']?\s+was not found on the server/i;

export function isServerActionMismatchError(errorOrMessage: unknown): boolean {
    const details = extractErrorDetails(errorOrMessage);
    const message = details.message;
    const lowerMessage = message.toLowerCase();

    return (
        lowerMessage.includes('failed to find server action') ||
        SERVER_ACTION_NOT_FOUND_REGEX.test(message) ||
        (lowerMessage.includes('server action') &&
            lowerMessage.includes('was not found on the server'))
    );
}

export function resolveUserFriendlyErrorDescription(options: {
    errorMessage?: string | null;
    chunkError: boolean;
    serverActionMismatch?: boolean;
    description?: string;
}): string {
    const isStaleAction =
        options.serverActionMismatch ||
        (typeof options.errorMessage === 'string' &&
            isServerActionMismatchError(options.errorMessage));

    if (options.chunkError || isStaleAction) {
        return 'De website is zojuist bijgewerkt of een onderdeel kon niet worden geladen. Ververs de pagina om verder te gaan.';
    }
    if (options.description) {
        return options.description;
    }
    return 'Er is iets onverwachts misgegaan bij het verwerken van je verzoek. Probeer het opnieuw of neem contact op met de ICT-commissie als het probleem blijft bestaan.';
}

export function isChunkLoadError(errorOrMessage: unknown): boolean {
    const details = extractErrorDetails(errorOrMessage);
    const lowerName = details.name.toLowerCase();
    const lowerMessage = details.message.toLowerCase();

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
    source?: ClientErrorSource;
    isOffline?: boolean;
    appOrigin?: string | null;
}): boolean {
    if (input.isOffline) {
        return true;
    }

    const lowerMessage = input.message.trim().toLowerCase();
    const lowerName = (input.name ?? '').trim().toLowerCase();
    const digest = (input.digest ?? '').trim();
    const lowerFilename = (input.filename ?? '').trim().toLowerCase();
    const lowerStack = (input.stack ?? '').trim().toLowerCase();

    if (!lowerMessage) {
        return true;
    }

    if (lowerMessage.includes('/api/client-errors')) {
        return true;
    }

    if (input.source === 'console-error' && lowerMessage.startsWith('warning:')) {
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

    if (
        !lowerStack &&
        (lowerMessage === 'load failed' || lowerMessage === 'typeerror: load failed')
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

    const resolvedOrigin = normalizeOrigin(
        input.appOrigin ?? (typeof window !== 'undefined' ? window.location.origin : null)
    );
    if (isThirdPartyOriginError(input.filename, input.stack, resolvedOrigin)) {
        return true;
    }

    return false;
}

export function extractReportableConsoleError(
    args: unknown[],
    appOrigin?: string | null
): ReportableConsoleError | null {
    if (args.length === 0) {
        return null;
    }

    const firstArg = args[0];
    if (typeof firstArg === 'string') {
        const trimmed = firstArg.trim();
        if (
            trimmed.startsWith('Warning:') ||
            trimmed.startsWith('React will try to recreate') ||
            trimmed.includes('/api/client-errors')
        ) {
            return null;
        }
    }

    const errorArg = args.find((arg): arg is Error => arg instanceof Error);
    if (errorArg) {
        const prefix = typeof firstArg === 'string' && firstArg.trim().length > 0 ? firstArg.trim() : null;
        const message = prefix && !errorArg.message.includes(prefix)
            ? `${prefix}: ${errorArg.message || errorArg.name}`
            : errorArg.message || errorArg.name || 'Client console error';
        return {
            error: errorArg,
            name: errorArg.name || 'Error',
            message,
            stack: typeof errorArg.stack === 'string' ? errorArg.stack : null,
        };
    }

    const normalizedOrigin = normalizeOrigin(
        appOrigin ?? (typeof window !== 'undefined' ? window.location.origin : null)
    );

    for (const arg of args) {
        if (typeof arg === 'object' && arg !== null) {
            const candidate = arg as ErrorCandidate;
            if (typeof candidate.stack === 'string' && hasOwnAppFrame(candidate.stack, normalizedOrigin)) {
                const msg =
                    typeof candidate.message === 'string' && candidate.message.trim().length > 0
                        ? candidate.message.trim()
                        : typeof firstArg === 'string' && firstArg.trim().length > 0
                          ? firstArg.trim()
                          : 'Client console error';
                return {
                    name: typeof candidate.name === 'string' && candidate.name.trim().length > 0 ? candidate.name : 'Error',
                    message: msg,
                    stack: candidate.stack,
                };
            }
        }
    }

    return null;
}

function registerSessionErrorKey(dedupeKey: string): boolean {
    if (sessionReportedKeys.has(dedupeKey)) {
        return true;
    }

    let persistedKeys: string[] = Array.from(sessionReportedKeys);
    try {
        const raw = window.sessionStorage.getItem(SESSION_REPORTED_KEYS_STORAGE_KEY);
        if (raw) {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                persistedKeys = parsed.filter((item): item is string => typeof item === 'string');
                for (const item of persistedKeys) {
                    sessionReportedKeys.add(item);
                }
            }
        }
    } catch {
        // Fall back to in-memory set if sessionStorage is unavailable
    }

    if (sessionReportedKeys.has(dedupeKey)) {
        return true;
    }

    if (sessionReportedKeys.size >= MAX_UNIQUE_REPORTS_PER_SESSION) {
        return false;
    }

    sessionReportedKeys.add(dedupeKey);
    persistedKeys.push(dedupeKey);

    try {
        window.sessionStorage.setItem(
            SESSION_REPORTED_KEYS_STORAGE_KEY,
            JSON.stringify(persistedKeys.slice(-MAX_UNIQUE_REPORTS_PER_SESSION))
        );
    } catch {
        // Ignore storage quota/privacy errors
    }

    return true;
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
    if (typeof window === 'undefined' || isReportingClientError || input.autoReloaded) {
        return;
    }

    const isOffline =
        typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine;
    if (isOffline) {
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

    if (
        isIgnorableClientError({
            message,
            name,
            digest,
            filename,
            stack,
            source: input.source,
            isOffline,
            appOrigin: window.location.origin,
        })
    ) {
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

    if (!registerSessionErrorKey(dedupeKey)) {
        return;
    }

    recentReportTimestamps.set(dedupeKey, now);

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

    isReportingClientError = true;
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
    } finally {
        isReportingClientError = false;
    }
}
