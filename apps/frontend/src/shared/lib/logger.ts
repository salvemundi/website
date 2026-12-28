import { redactString, sanitizePayload } from '@salvemundi/logging/sanitizer';

export type ServerConsoleErrorSink = (
    sanitizedContext: string,
    sanitizedMessage: string,
    originalError?: unknown
) => void;

interface GlobalWithServerErrorSink {
    __salveMundiServerConsoleErrorSink?: ServerConsoleErrorSink;
}

export function registerServerConsoleErrorSink(sink: ServerConsoleErrorSink): void {
    (globalThis as GlobalWithServerErrorSink).__salveMundiServerConsoleErrorSink = sink;
}

export function logInternalError(message: string, context?: unknown) {
    const sanitizedMessage = redactString(message);
    const sanitizedContext = context ? sanitizePayload(context) : '';
    console.error(`[ERROR] ${sanitizedMessage}`, sanitizedContext);
}

export function logInfo(message: string, context?: unknown) {
    const sanitizedMessage = redactString(message);
    const sanitizedContext = context ? sanitizePayload(context) : '';
    console.log(`[INFO] ${sanitizedMessage}`, sanitizedContext);
}

export function logWarn(message: string, context?: unknown) {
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
    const sanitizedError = error !== undefined ? sanitizePayload(error) : undefined;

    if (sanitizedError !== undefined) {
        console.error(`[ERROR] ${sanitizedContext} | ${sanitizedMessage}`, sanitizedError);
    } else {
        console.error(`[ERROR] ${sanitizedContext} | ${sanitizedMessage}`);
    }

    if (typeof window === 'undefined') {
        const sink = (globalThis as GlobalWithServerErrorSink).__salveMundiServerConsoleErrorSink;
        if (sink) {
            try {
                sink(sanitizedContext, sanitizedMessage, error);
            } catch {
                // Never allow telemetry sink failures to disrupt application error handling
            }
        }
    }
}
