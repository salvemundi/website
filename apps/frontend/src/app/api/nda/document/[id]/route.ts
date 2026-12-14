import { NextRequest, NextResponse } from 'next/server';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import {
    ASSET_ID_SCHEMA,
    MAX_ASSET_BYTES,
    authorizeNdaDocumentAccess,
    readBoundedResponseBuffer,
} from '@/server/security/directus-assets';
import { logInternalError } from '@/server/utils/logger';

export const runtime = 'nodejs';

const ALLOWED_INLINE_MIME_EXT = new Map<string, string>([
    ['application/pdf', 'pdf'],
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/webp', 'webp'],
]);

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await getEnrichedSession();
    if (!session?.user.id) {
        return new NextResponse('Unauthorized', { status: 401 });
    }

    const { id } = await params;
    const validated = ASSET_ID_SCHEMA.safeParse(id);
    if (!validated.success) {
        return new NextResponse('Invalid Document ID', { status: 400 });
    }

    let access: 'allowed' | 'forbidden' | 'not_found';
    try {
        access = await authorizeNdaDocumentAccess(id, session.user);
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        logInternalError(`[api/nda/document/route.ts][GET] Access check failed: ${message}`, { id });
        return new NextResponse('Document access check failed', { status: 500 });
    }

    if (access === 'not_found') {
        return new NextResponse('Document not found', { status: 404 });
    }

    if (access === 'forbidden') {
        return new NextResponse('Forbidden', { status: 403 });
    }

    const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
    const token = process.env.DIRECTUS_STATIC_TOKEN;
    if (!directusUrl || !token) {
        logInternalError('[api/nda/document/route.ts][GET] Missing Directus configuration', { id });
        return new NextResponse('Document service unavailable', { status: 500 });
    }

    try {
        const res = await fetch(`${directusUrl}/assets/${id}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
        });

        if (!res.ok) {
            logInternalError(`[api/nda/document/route.ts][GET] Upstream status ${res.status}`, { id });
            return new NextResponse('Document not found', {
                status: res.status === 404 ? 404 : 502,
            });
        }

        const buffer = await readBoundedResponseBuffer(res, MAX_ASSET_BYTES);
        if (!buffer) {
            return new NextResponse('Document exceeds size limit', { status: 413 });
        }

        const rawMime = (res.headers.get('content-type') || 'application/octet-stream')
            .split(';')[0]
            .trim()
            .toLowerCase();
        const safeExt = ALLOWED_INLINE_MIME_EXT.get(rawMime);
        const downloadRequested = request.nextUrl.searchParams.has('download');

        const headers: Record<string, string> = safeExt
            ? {
                  'Content-Type': rawMime,
                  'Content-Disposition': downloadRequested
                      ? `attachment; filename="nda-${id}.${safeExt}"`
                      : `inline; filename="nda-${id}.${safeExt}"`,
                  'Cache-Control': 'private, no-store',
                  'X-Content-Type-Options': 'nosniff',
                  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'self'",
              }
            : {
                  'Content-Type': 'application/octet-stream',
                  'Content-Disposition': `attachment; filename="nda-${id}.bin"`,
                  'Cache-Control': 'private, no-store',
                  'X-Content-Type-Options': 'nosniff',
                  'Content-Security-Policy': "default-src 'none'; sandbox",
              };

        return new Response(new Uint8Array(buffer), {
            status: 200,
            headers,
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        logInternalError(`[api/nda/document/route.ts][GET] Document fetch failed: ${message}`, { id });
        return new NextResponse('Document fetch failed', { status: 500 });
    }
}
