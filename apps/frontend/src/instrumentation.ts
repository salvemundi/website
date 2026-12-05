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

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
    if (process.env.NEXT_RUNTIME !== 'nodejs') {
        return;
    }

    const digest = extractDigest(err);
    if (digest?.startsWith('NEXT_REDIRECT') || digest?.startsWith('NEXT_NOT_FOUND')) {
        return;
    }

    const [{ logEvent }, { db }] = await Promise.all([
        import('@salvemundi/logging'),
        import('@/lib/database/db'),
    ]);

    const cleanPath = stripPathQueryAndHash(request.path);
    const resourceId = context.routePath || cleanPath;

    await logEvent(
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
        db
    );
};
