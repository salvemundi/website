'use client';

import { useEffect } from 'react';
import {
    attemptChunkErrorRecovery,
    isChunkLoadError,
    reportClientError,
} from '@/lib/utils/client-error-reporting';

export function ClientErrorReporter(): null {
    useEffect(() => {
        const handleWindowError = (event: Event): void => {
            if (event instanceof ErrorEvent) {
                const rawError: unknown = (event as { error?: unknown }).error;
                const candidate: unknown = rawError ?? event.message;
                const chunkError = isChunkLoadError(candidate, event.filename);
                const autoReloaded = chunkError ? attemptChunkErrorRecovery() : false;

                reportClientError({
                    source: 'window-error',
                    error: rawError,
                    message: event.message ? event.message : undefined,
                    filename: event.filename ? event.filename : null,
                    lineno: typeof event.lineno === 'number' ? event.lineno : null,
                    colno: typeof event.colno === 'number' ? event.colno : null,
                    autoReloaded,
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
                reportClientError({
                    source: 'window-error',
                    name: 'ChunkLoadError',
                    message: `Failed to load chunk ${chunkPath}`,
                    filename: chunkPath,
                    autoReloaded,
                });
            }
        };

        const handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
            const reason: unknown = event.reason;
            const chunkError = isChunkLoadError(reason);
            const autoReloaded = chunkError ? attemptChunkErrorRecovery() : false;

            reportClientError({
                source: 'unhandled-rejection',
                error: reason,
                autoReloaded,
            });
        };

        window.addEventListener('error', handleWindowError, true);
        window.addEventListener('unhandledrejection', handleUnhandledRejection);

        return () => {
            window.removeEventListener('error', handleWindowError, true);
            window.removeEventListener('unhandledrejection', handleUnhandledRejection);
        };
    }, []);

    return null;
}
