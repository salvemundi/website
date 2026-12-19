import { NextRequest } from 'next/server';
import sharp from 'sharp';
import {
    ASSET_ID_SCHEMA,
    MAX_ASSET_BYTES,
    MAX_SVG_BYTES,
    MAX_SVG_INPUT_PIXELS,
    OVERSIZED_RASTER_CAP_BYTES,
    buildOversizedRasterCapParams,
    createBoundedPassThroughStream,
    isOversizedRasterCapCandidate,
    isPrivateDirectusAsset,
    parseContentLength,
    readBoundedResponseBuffer,
    sanitizeAssetParams,
} from '@/server/security/directus-assets';
import { logInternalError } from '@/server/utils/logger';

export const runtime = 'nodejs';

const FETCH_TIMEOUT_MS = 15_000;
const TRANSFORM_TIMEOUT_MS = 25_000;

function isTimeoutOrAbortError(error: unknown): boolean {
    return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

function errorResponse(message: string, status: number): Response {
    return new Response(message, {
        status,
        headers: {
            'Content-Type': 'text/plain',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

async function fetchWithRetry(
    url: string,
    options: RequestInit,
    timeoutMs: number,
    retries = 3
): Promise<Response> {
    for (let i = 0; i < retries; i++) {
        try {
            const res = await fetch(url, {
                ...options,
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (res.ok || res.status < 500) return res;
        } catch (error) {
            if (isTimeoutOrAbortError(error) || i === retries - 1) throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * Math.pow(2, i)));
    }
    throw new Error('Fetch failed after retries');
}

async function readSafeDirectusErrorReason(res: Response): Promise<string> {
    try {
        const text = await res.text();
        const parsed = JSON.parse(text) as {
            errors?: { message?: string; extensions?: { code?: string } }[];
        };
        const first = parsed.errors?.[0];
        const code = first?.extensions?.code;
        const message = first?.message;
        if (code && message) return `${code}: ${message}`;
        if (code) return code;
        if (message) return message;
        return `status ${res.status}`;
    } catch {
        return `status ${res.status}`;
    }
}

async function buildAssetSuccessResponse(res: Response, id: string): Promise<Response> {
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const lowerContentType = contentType.toLowerCase();
    const isSvg = lowerContentType.includes('svg');

    if (isSvg) {
        const buffer = await readBoundedResponseBuffer(res, MAX_SVG_BYTES);
        if (!buffer) {
            return errorResponse('Asset exceeds size limit', 413);
        }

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
            return errorResponse('Unsupported SVG asset', 415);
        }
    }

    const declaredLength = parseContentLength(res.headers.get('content-length'));
    if (declaredLength !== null && declaredLength > MAX_ASSET_BYTES) {
        await res.body?.cancel();
        return errorResponse('Asset exceeds size limit', 413);
    }

    const headers: Record<string, string> = {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
    };
    if (declaredLength !== null) {
        headers['Content-Length'] = String(declaredLength);
    }
    if (lowerContentType.includes('html') || lowerContentType.includes('xml')) {
        headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
        headers['Content-Disposition'] = 'attachment';
    }

    if (res.body) {
        const boundedStream = createBoundedPassThroughStream(res.body, MAX_ASSET_BYTES);
        return new Response(boundedStream, {
            status: 200,
            headers,
        });
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_ASSET_BYTES) {
        return errorResponse('Asset exceeds size limit', 413);
    }

    return new Response(arrayBuffer, {
        status: 200,
        headers,
    });
}

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const validated = ASSET_ID_SCHEMA.safeParse(id);

    if (!validated.success) {
        return errorResponse('Invalid Asset ID', 400);
    }

    try {
        if (await isPrivateDirectusAsset(id)) {
            return errorResponse('Asset not found', 404);
        }
    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logInternalError(`[route.ts][GET] Private asset check failed: ${errorMessage}`, { id });
        return errorResponse('Asset fetch failed', 500);
    }

    const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
    const token = process.env.DIRECTUS_STATIC_TOKEN;

    if (!directusUrl || !token) {
        logInternalError('[route.ts][GET] Missing Directus configuration', { id });
        return errorResponse('Asset service unavailable', 500);
    }

    const authHeaders = { Authorization: `Bearer ${token}` };
    const isDownload = request.nextUrl.searchParams.has('download');
    const sanitizedParams = sanitizeAssetParams(request.nextUrl.searchParams);
    const query = sanitizedParams.toString();
    const isExplicitTransform = !isDownload && query.length > 0;

    try {
        const upstreamUrl = `${directusUrl}/assets/${id}${query ? `?${query}` : ''}`;
        const res = await fetchWithRetry(
            upstreamUrl,
            { headers: authHeaders, cache: 'no-store' },
            isExplicitTransform ? TRANSFORM_TIMEOUT_MS : FETCH_TIMEOUT_MS
        );

        if (res.status === 400 && isExplicitTransform) {
            const reason = await readSafeDirectusErrorReason(res);
            logInternalError(`[route.ts][GET] Directus transform rejected (${reason})`, { id });

            const fallbackRes = await fetchWithRetry(
                `${directusUrl}/assets/${id}`,
                { headers: authHeaders, cache: 'no-store' },
                FETCH_TIMEOUT_MS
            );

            if (!fallbackRes.ok) {
                await fallbackRes.body?.cancel();
                return errorResponse('Asset transform unavailable', fallbackRes.status === 404 ? 404 : 422);
            }

            const fallbackLength = parseContentLength(fallbackRes.headers.get('content-length'));
            if (fallbackLength !== null && fallbackLength > MAX_ASSET_BYTES) {
                await fallbackRes.body?.cancel();
                return errorResponse('Asset exceeds size limit', 413);
            }

            return buildAssetSuccessResponse(fallbackRes, id);
        }

        if (!res.ok) {
            await res.body?.cancel();
            logInternalError(`[route.ts][GET] Asset Route Error: ${res.status}`, { id });
            return errorResponse('Asset not found', res.status === 404 ? 404 : 502);
        }

        if (!isDownload && !isExplicitTransform) {
            const contentType = res.headers.get('content-type');
            const declaredLength = parseContentLength(res.headers.get('content-length'));

            if (
                isOversizedRasterCapCandidate(contentType) &&
                declaredLength !== null &&
                declaredLength > OVERSIZED_RASTER_CAP_BYTES
            ) {
                await res.body?.cancel();

                const capQuery = buildOversizedRasterCapParams().toString();
                const capRes = await fetchWithRetry(
                    `${directusUrl}/assets/${id}?${capQuery}`,
                    { headers: authHeaders, cache: 'no-store' },
                    TRANSFORM_TIMEOUT_MS
                );

                if (capRes.ok) {
                    return buildAssetSuccessResponse(capRes, id);
                }

                if (capRes.status === 400) {
                    const reason = await readSafeDirectusErrorReason(capRes);
                    logInternalError(`[route.ts][GET] Directus oversized-cap transform rejected (${reason})`, { id });

                    if (declaredLength > MAX_ASSET_BYTES) {
                        return errorResponse('Asset exceeds size limit', 413);
                    }

                    const fallbackRes = await fetchWithRetry(
                        `${directusUrl}/assets/${id}`,
                        { headers: authHeaders, cache: 'no-store' },
                        FETCH_TIMEOUT_MS
                    );
                    if (fallbackRes.ok) {
                        return buildAssetSuccessResponse(fallbackRes, id);
                    }
                    await fallbackRes.body?.cancel();
                    return errorResponse('Asset transform unavailable', 422);
                }

                await capRes.body?.cancel();
                logInternalError(`[route.ts][GET] Oversized-cap Asset Route Error: ${capRes.status}`, { id });
                return errorResponse('Asset not found', capRes.status === 404 ? 404 : 502);
            }
        }

        return buildAssetSuccessResponse(res, id);
    } catch (error: unknown) {
        if (isTimeoutOrAbortError(error)) {
            logInternalError('[route.ts][GET] Upstream asset request timed out', { id });
            return errorResponse('Gateway Timeout', 504);
        }

        const errorMessage = error instanceof Error ? error.message : String(error);
        logInternalError(`[route.ts][GET] Critical asset fetch error: ${errorMessage}`, { id });
        return errorResponse('Asset fetch failed', 500);
    }
}
