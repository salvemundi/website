import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { z } from 'zod';
import { logInternalError } from '@/server/utils/logger';

export const runtime = 'nodejs';

const assetIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

const ALLOWED_ASSET_PARAMS = new Set([
    'width',
    'height',
    'fit',
    'quality',
    'format',
    'download',
    'withoutEnlargement',
]);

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
    const validated = assetIdSchema.safeParse(id);

    if (!validated.success) {
        return new NextResponse('Invalid Asset ID', { status: 400 });
    }

    const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
    const token = process.env.DIRECTUS_STATIC_TOKEN;

    if (!token) {
        return new NextResponse('DIRECTUS_STATIC_TOKEN missing', { status: 500 });
    }

    const sanitizedParams = new URLSearchParams();
    for (const [key, value] of request.nextUrl.searchParams.entries()) {
        if (ALLOWED_ASSET_PARAMS.has(key)) {
            sanitizedParams.append(key, value);
        }
    }
    const query = sanitizedParams.toString();
    const url = `${directusUrl}/assets/${id}${query ? `?${query}` : ''}`;

    try {
        const res = await fetchWithRetry(url, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store'
        });

        if (!res.ok) {
            logInternalError(`[route.ts][GET] Asset Route Error: ${res.status}`, { id });
            return new Response(`Asset fetch failed with status: ${res.status}`, {
                status: res.status,
                headers: { 'Content-Type': 'text/plain' }
            });
        }

        const contentType = res.headers.get('content-type') || 'application/octet-stream';
        const arrayBuffer = await res.arrayBuffer();
        const lowerContentType = contentType.toLowerCase();

        if (lowerContentType.includes('svg')) {
            try {
                const pngBuffer = await sharp(Buffer.from(arrayBuffer), { density: 300 })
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

        return new Response(arrayBuffer, {
            status: 200,
            headers,
        });
    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logInternalError(`[route.ts][GET] Critical asset fetch error: ${errorMessage}`, { id });
        return new Response(`Critical asset fetch error: ${errorMessage}`, {
            status: 500,
            headers: { 'Content-Type': 'text/plain' }
        });
    }
}