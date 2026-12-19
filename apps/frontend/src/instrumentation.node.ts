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

export async function registerNodeInstrumentation(): Promise<void> {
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

export const handleNodeRequestError: Instrumentation.onRequestError = async (err, request, context) => {
    const digest = extractDigest(err);
    if (digest?.startsWith('NEXT_REDIRECT') || digest?.startsWith('NEXT_NOT_FOUND')) {
        return;
    }

    try {
        const {
            classifyRequestErrorTelemetry,
            dispatchServerTelemetryEvent,
            isErrorTelemetryEnabled,
        } = await import('@/server/utils/error-telemetry');
        if (!isErrorTelemetryEnabled()) {
            return;
        }

        const cleanPath = stripPathQueryAndHash(request.path);
        const resourceId = context.routePath || cleanPath;
        const classification = classifyRequestErrorTelemetry({
            error: err,
            routeType: context.routeType,
            headers: request.headers,
        });

        await dispatchServerTelemetryEvent(
            {
                action: 'systeem.server.error',
                stream: classification.stream,
                domain: 'systeem',
                severity: classification.severity,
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
                    ...(classification.actionHeaders ?? {}),
                },
            },
            { skipDedupe: classification.skipDedupe }
        );
    } catch (telemetryErr: unknown) {
        const message = telemetryErr instanceof Error ? telemetryErr.message : String(telemetryErr);
        process.stderr.write(`[instrumentation] onRequestError telemetry failed: ${message}\n`);
    }
};
