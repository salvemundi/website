import { redactString, sanitizePayload } from '@salvemundi/logging/sanitizer';

type ServerLogLevel = 'info' | 'warn' | 'error';

export type ServerLogWriter = (
    level: ServerLogLevel,
    message: string,
    meta?: unknown
) => void;

export type ServerConsoleErrorSink = (
    sanitizedContext: string,
    sanitizedMessage: string,
    originalError?: unknown
) => void;

interface GlobalWithServerLogHooks {
    __salveMundiServerConsoleErrorSink?: ServerConsoleErrorSink;
    __salveMundiServerLogWriter?: ServerLogWriter;
}

export function registerServerLogWriter(writer: ServerLogWriter): void {
    (globalThis as GlobalWithServerLogHooks).__salveMundiServerLogWriter = writer;
}

export function registerServerConsoleErrorSink(sink: ServerConsoleErrorSink): void {
    (globalThis as GlobalWithServerLogHooks).__salveMundiServerConsoleErrorSink = sink;
}

function writeServerLog(level: ServerLogLevel, message: string, meta?: unknown): void {
    const writer = (globalThis as GlobalWithServerLogHooks).__salveMundiServerLogWriter;
    if (writer) {
        writer(level, message, meta);
        return;
    }

    const safeMessage = redactString(message, { redactUuids: false });
    const safeMeta =
        meta !== undefined
            ? sanitizePayload(meta, { maxBytes: 4096, redactUuids: false })
            : undefined;
    const line = JSON.stringify({
        ts: new Date().toISOString(),
        level,
        service: 'frontend',
        msg: safeMessage,
        ...(safeMeta !== undefined ? { meta: safeMeta } : {}),
    });

    if (level === 'info') {
        console.log(line);
    } else if (level === 'warn') {
        console.warn(line);
    } else {
        console.error(line);
    }
}

export function logInternalError(message: string, context?: unknown) {
    if (typeof window === 'undefined') {
        writeServerLog('error', message, context);
        return;
    }
    const sanitizedMessage = redactString(message);
    const sanitizedContext = context ? sanitizePayload(context) : '';
    console.error(`[ERROR] ${sanitizedMessage}`, sanitizedContext);
}

export function logInfo(message: string, context?: unknown) {
    if (typeof window === 'undefined') {
        writeServerLog('info', message, context);
        return;
    }
    const sanitizedMessage = redactString(message);
    const sanitizedContext = context ? sanitizePayload(context) : '';
    console.log(`[INFO] ${sanitizedMessage}`, sanitizedContext);
}

export function logWarn(message: string, context?: unknown) {
    if (typeof window === 'undefined') {
        writeServerLog('warn', message, context);
        return;
    }
    const sanitizedMessage = redactString(message);
    const sanitizedContext = context ? sanitizePayload(context) : '';
    console.warn(`[WARN] ${sanitizedMessage}`, sanitizedContext);
}

export function safeConsoleError(context: string, error?: unknown) {
    const rawMessage = error instanceof Error
        ? error.message
        : typeof error === 'string'
            ? error
            : error
                ? String(error)
                : 'Onbekende of onverwachte fout';

    const sanitizedMessage = redactString(rawMessage);
    const sanitizedContext = redactString(context);

    if (typeof window === 'undefined') {
        writeServerLog(
            'error',
            `${sanitizedContext} | ${sanitizedMessage}`,
            error !== undefined ? { error } : undefined
        );

        const sink = (globalThis as GlobalWithServerLogHooks).__salveMundiServerConsoleErrorSink;
        if (sink) {
            try {
                sink(sanitizedContext, sanitizedMessage, error);
            } catch {
                // Never allow telemetry sink failures to disrupt application error handling
            }
        }
        return;
    }

    const sanitizedError = error !== undefined ? sanitizePayload(error) : undefined;
    if (sanitizedError !== undefined) {
        console.error(`[ERROR] ${sanitizedContext} | ${sanitizedMessage}`, sanitizedError);
    } else {
        console.error(`[ERROR] ${sanitizedContext} | ${sanitizedMessage}`);
    }
}
