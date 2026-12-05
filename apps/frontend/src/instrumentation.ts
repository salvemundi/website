import type { Instrumentation } from 'next';

function extractDigest(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null || !('digest' in error)) {
        return undefined;
    }
    const digest = (error as { digest?: unknown }).digest;
    return typeof digest === 'string' && digest.length > 0 ? digest : undefined;
}

function stripPathQueryAndHash(rawPath: string): string {
    const withoutHash = rawPath.split('#')[0] ?? '/';
    const withoutQuery = (withoutHash.split('?')[0] ?? '/').trim();
    const withSlash = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
    return withSlash.slice(0, 255) || '/';
}

export async function register(): Promise<void> {
    if (process.env.NEXT_RUNTIME !== 'nodejs') {
        return;
    }

    try {
        const [{ registerServerConsoleErrorSink }, { reportServerConsoleError }] = await Promise.all([
            import('@/server/utils/logger'),
            import('@/server/utils/error-telemetry'),
        ]);
        registerServerConsoleErrorSink(reportServerConsoleError);
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`[instrumentation] Failed to register server error sink: ${message}\n`);
    }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
    if (process.env.NEXT_RUNTIME !== 'nodejs') {
        return;
    }

    const digest = extractDigest(err);
    if (digest?.startsWith('NEXT_REDIRECT') || digest?.startsWith('NEXT_NOT_FOUND')) {
        return;
    }

    try {
        const { dispatchServerTelemetryEvent, isErrorTelemetryEnabled } = await import(
            '@/server/utils/error-telemetry'
        );
        if (!isErrorTelemetryEnabled()) {
            return;
        }

        const cleanPath = stripPathQueryAndHash(request.path);
        const resourceId = context.routePath || cleanPath;

        await dispatchServerTelemetryEvent(
            {
                action: 'systeem.server.error',
                stream: 'alert',
                domain: 'systeem',
                severity: 'error',
                outcome: 'failure',
                actorType: 'system',
                actorLabel: 'Next.js Server',
                resourceType: context.routeType,
                resourceId,
                resourceLabel: cleanPath,
                error: err,
                metadata: {
                    method: request.method,
                    pathname: cleanPath,
                    route_path: context.routePath,
                    route_type: context.routeType,
                    router_kind: context.routerKind,
                    render_source: context.renderSource,
                    ...(digest ? { digest } : {}),
                },
            },
            { skipDedupe: true }
        );
    } catch (telemetryErr: unknown) {
        const message = telemetryErr instanceof Error ? telemetryErr.message : String(telemetryErr);
        process.stderr.write(`[instrumentation] onRequestError telemetry failed: ${message}\n`);
    }
};
