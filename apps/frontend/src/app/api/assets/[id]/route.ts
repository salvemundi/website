import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import {
    ASSET_ID_SCHEMA,
    MAX_ASSET_BYTES,
    MAX_SVG_BYTES,
    MAX_SVG_INPUT_PIXELS,
    isPrivateDirectusAsset,
    readBoundedResponseBuffer,
    sanitizeAssetParams,
} from '@/server/security/directus-assets';
import { logInternalError } from '@/server/utils/logger';

export const runtime = 'nodejs';

async function fetchWithRetry(url: string, options: RequestInit, retries = 3): Promise<Response> {
    for (let i = 0; i < retries; i++) {
        try {
            const res = await fetch(url, options);
            if (res.ok || res.status < 500) return res;
        } catch (error) {
            if (i === retries - 1) throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 500 * Math.pow(2, i)));
    }
    throw new Error('Fetch failed after retries');
}

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const validated = ASSET_ID_SCHEMA.safeParse(id);

    if (!validated.success) {
        return new NextResponse('Invalid Asset ID', { status: 400 });
    }

    try {
        if (await isPrivateDirectusAsset(id)) {
            return new NextResponse('Asset not found', { status: 404 });
        }
    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logInternalError(`[route.ts][GET] Private asset check failed: ${errorMessage}`, { id });
        return new NextResponse('Asset fetch failed', { status: 500 });
    }

    const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
    const token = process.env.DIRECTUS_STATIC_TOKEN;

    if (!directusUrl || !token) {
        logInternalError('[route.ts][GET] Missing Directus configuration', { id });
        return new NextResponse('Asset service unavailable', { status: 500 });
    }

    const sanitizedParams = sanitizeAssetParams(request.nextUrl.searchParams);
    const query = sanitizedParams.toString();
    const url = `${directusUrl}/assets/${id}${query ? `?${query}` : ''}`;

    try {
        const res = await fetchWithRetry(url, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store'
        });

        if (!res.ok) {
            logInternalError(`[route.ts][GET] Asset Route Error: ${res.status}`, { id });
            return new Response('Asset not found', {
                status: res.status === 404 ? 404 : 502,
                headers: { 'Content-Type': 'text/plain' }
            });
        }

        const contentType = res.headers.get('content-type') || 'application/octet-stream';
        const lowerContentType = contentType.toLowerCase();
        const isSvg = lowerContentType.includes('svg');

        const buffer = await readBoundedResponseBuffer(res, isSvg ? MAX_SVG_BYTES : MAX_ASSET_BYTES);
        if (!buffer) {
            return new Response('Asset exceeds size limit', {
                status: 413,
                headers: { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' }
            });
        }

        if (isSvg) {
            try {
                const pngBuffer = await sharp(buffer, {
                    density: 150,
                    limitInputPixels: MAX_SVG_INPUT_PIXELS,
                })
                    .png()
                    .toBuffer();

                return new Response(new Uint8Array(pngBuffer), {
                    status: 200,
                    headers: {
                        'Content-Type': 'image/png',
                        'Cache-Control': 'public, max-age=31536000, immutable',
                        'X-Content-Type-Options': 'nosniff',
                    },
                });
            } catch (svgError: unknown) {
                const svgErrorMessage = svgError instanceof Error ? svgError.message : String(svgError);
                logInternalError(`[route.ts][GET] Failed to rasterize SVG asset: ${svgErrorMessage}`, { id });
                return new Response('Unsupported SVG asset', {
                    status: 415,
                    headers: {
                        'Content-Type': 'text/plain',
                        'X-Content-Type-Options': 'nosniff',
                    },
                });
            }
        }

        const headers: Record<string, string> = {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
        };
        if (lowerContentType.includes('html') || lowerContentType.includes('xml')) {
            headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
            headers['Content-Disposition'] = 'attachment';
        }

        return new Response(new Uint8Array(buffer), {
            status: 200,
            headers,
        });
    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logInternalError(`[route.ts][GET] Critical asset fetch error: ${errorMessage}`, { id });
        return new Response('Asset fetch failed', {
            status: 500,
            headers: { 'Content-Type': 'text/plain' }
        });
    }
}
