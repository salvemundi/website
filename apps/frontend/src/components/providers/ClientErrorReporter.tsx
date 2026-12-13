'use client';

import { useEffect } from 'react';
import {
    attemptChunkErrorRecovery,
    extractReportableConsoleError,
    isChunkLoadError,
    reportClientError,
} from '@/lib/utils/client-error-reporting';

export function ClientErrorReporter(): null {
    useEffect(() => {
        const handleWindowError = (event: Event): void => {
            if (event instanceof ErrorEvent) {
                const rawError: unknown = (event as { error?: unknown }).error;
                const candidate: unknown = rawError ?? event.message;
                const chunkError = isChunkLoadError(candidate);
                const autoReloaded = chunkError ? attemptChunkErrorRecovery() : false;
                if (autoReloaded) {
                    return;
                }

                reportClientError({
                    source: 'window-error',
                    error: rawError,
                    message: event.message ? event.message : undefined,
                    filename: event.filename ? event.filename : null,
                    lineno: typeof event.lineno === 'number' ? event.lineno : null,
                    colno: typeof event.colno === 'number' ? event.colno : null,
                    autoReloaded: false,
                });
                return;
            }

            const target = event.target;
            if (target instanceof HTMLScriptElement && target.src.includes('/_next/static/chunks/')) {
                let chunkPath = target.src;
                try {
                    chunkPath = new URL(target.src, window.location.origin).pathname;
                } catch {
                    // Keep original src string if URL parsing fails
                }

                const autoReloaded = attemptChunkErrorRecovery();
                if (autoReloaded) {
                    return;
                }
                reportClientError({
                    source: 'window-error',
                    name: 'ChunkLoadError',
                    message: `Failed to load chunk ${chunkPath}`,
                    filename: chunkPath,
                    autoReloaded: false,
                });
            }
        };

        const handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
            const reason: unknown = event.reason;
            const chunkError = isChunkLoadError(reason);
            const autoReloaded = chunkError ? attemptChunkErrorRecovery() : false;
            if (autoReloaded) {
                return;
            }

            reportClientError({
                source: 'unhandled-rejection',
                error: reason,
                autoReloaded: false,
            });
        };

        window.addEventListener('error', handleWindowError, true);
        window.addEventListener('unhandledrejection', handleUnhandledRejection);

        let restoreConsoleError: (() => void) | null = null;
        if (process.env.NODE_ENV === 'production') {
            const originalConsoleError = console.error;
            let inConsoleBridge = false;

            console.error = (...args: unknown[]): void => {
                originalConsoleError.apply(console, args);

                if (inConsoleBridge) {
                    return;
                }

                inConsoleBridge = true;
                try {
                    const reportable = extractReportableConsoleError(args, window.location.origin);
                    if (reportable) {
                        reportClientError({
                            source: 'console-error',
                            error: reportable.error,
                            name: reportable.name,
                            message: reportable.message,
                            stack: reportable.stack,
                        });
                    }
                } catch {
                    // Never allow telemetry bridge to disrupt console.error
                } finally {
                    inConsoleBridge = false;
                }
            };

            restoreConsoleError = () => {
                console.error = originalConsoleError;
            };
        }

        return () => {
            window.removeEventListener('error', handleWindowError, true);
            window.removeEventListener('unhandledrejection', handleUnhandledRejection);
            restoreConsoleError?.();
        };
    }, []);

    return null;
}
