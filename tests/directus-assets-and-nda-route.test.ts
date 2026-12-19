import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { COMMITTEES } from '../apps/frontend/src/shared/lib/permissions-config';

function makeNextRequest(url: string) {
    return Object.assign(new Request(url), { nextUrl: new URL(url) }) as never;
}

const VALID_PUBLIC_UUID = '11111111-1111-4111-8111-111111111111';
const VALID_PRIVATE_NDA_UUID = '22222222-2222-4222-8222-222222222222';
const VALID_NON_NDA_UUID = '33333333-3333-4333-8333-333333333333';
const VALID_MEMBER_SIG_UUID = '44444444-4444-4444-8444-444444444444';

interface MockSession {
    user: {
        id: string;
        email: string;
        committees?: { id: number; name: string; azure_group_id: string; is_leader?: boolean }[];
    };
}

let currentSession: MockSession | null = null;
let privateAssetIds = new Set<string>([VALID_PRIVATE_NDA_UUID, VALID_MEMBER_SIG_UUID]);
let privateAssetCheckShouldThrow = false;
let ndaAccessByKey = new Map<string, 'allowed' | 'forbidden' | 'not_found'>();

// Queue of DB responses for real authorizeNdaDocumentAccess unit tests
let dbSelectQueue: unknown[][] = [];

const mockGetEnrichedSession = mock(async () => currentSession);
const mockLogInternalError = mock(() => {});
const mockIsPrivateDirectusAsset = mock(async (fileId: string) => {
    if (privateAssetCheckShouldThrow) {
        throw new Error('DB connection refused');
    }
    return privateAssetIds.has(fileId);
});
const mockAuthorizeNdaDocumentAccess = mock(
    async (fileId: string, user: { id: string }): Promise<'allowed' | 'forbidden' | 'not_found'> => {
        return ndaAccessByKey.get(`${user.id}:${fileId}`) ?? 'not_found';
    }
);

mock.module('server-only', () => ({}));
mock.module('next/server', () => ({
    NextRequest: Request,
    NextResponse: Response,
}));
mock.module('@/server/auth/auth-utils', () => ({
    getEnrichedSession: mockGetEnrichedSession,
}));
mock.module('@/server/utils/logger', () => ({
    logInternalError: mockLogInternalError,
    safeConsoleError: mock(() => {}),
}));
mock.module('@salvemundi/db', () => ({
    db: {
        select: () => ({
            from: () => ({
                where: () => ({
                    limit: async () => dbSelectQueue.shift() ?? [],
                }),
            }),
        }),
    },
    schema: {
        nda_templates: { id: 'id', document: 'document' },
        nda_signatures: {
            id: 'id',
            user_id: 'user_id',
            nda_template_id: 'nda_template_id',
            signed_document: 'signed_document',
            member_signature: 'member_signature',
        },
    },
}));

const realDirectusAssets = await import(
    '../apps/frontend/src/server/security/directus-assets'
);

mock.module('@/server/security/directus-assets', () => ({
    ASSET_ID_SCHEMA: realDirectusAssets.ASSET_ID_SCHEMA,
    MAX_ASSET_BYTES: realDirectusAssets.MAX_ASSET_BYTES,
    MAX_SVG_BYTES: realDirectusAssets.MAX_SVG_BYTES,
    MAX_SVG_INPUT_PIXELS: realDirectusAssets.MAX_SVG_INPUT_PIXELS,
    OVERSIZED_RASTER_CAP_BYTES: realDirectusAssets.OVERSIZED_RASTER_CAP_BYTES,
    buildOversizedRasterCapParams: realDirectusAssets.buildOversizedRasterCapParams,
    buildPresetTransformParams: realDirectusAssets.buildPresetTransformParams,
    createBoundedPassThroughStream: realDirectusAssets.createBoundedPassThroughStream,
    isOversizedRasterCapCandidate: realDirectusAssets.isOversizedRasterCapCandidate,
    parseContentLength: realDirectusAssets.parseContentLength,
    resolveImageAssetPreset: realDirectusAssets.resolveImageAssetPreset,
    sanitizeAssetParams: realDirectusAssets.sanitizeAssetParams,
    readBoundedResponseBuffer: realDirectusAssets.readBoundedResponseBuffer,
    isPrivateDirectusAsset: mockIsPrivateDirectusAsset,
    authorizeNdaDocumentAccess: mockAuthorizeNdaDocumentAccess,
}));

const { GET: getNdaDocumentRoute } = await import(
    '../apps/frontend/src/app/api/nda/document/[id]/route'
);
const { GET: getPublicAssetRoute } = await import(
    '../apps/frontend/src/app/api/assets/[id]/route'
);

const originalFetch = globalThis.fetch;
const originalDirectusUrl = process.env.INTERNAL_DIRECTUS_URL;
const originalDirectusToken = process.env.DIRECTUS_STATIC_TOKEN;

describe('authorizeNdaDocumentAccess (horizontal IDOR & role authorization)', () => {
    beforeEach(() => {
        dbSelectQueue = [];
    });

    it('denies member without NDA beheer role from accessing another member signed_document (forbidden)', async () => {
        // 1st query: nda_templates -> [], 2nd query: nda_signatures -> belongs to other-user
        dbSelectQueue = [[], [{ id: 10, userId: 'other-user' }]];

        const result = await realDirectusAssets.authorizeNdaDocumentAccess(VALID_PRIVATE_NDA_UUID, {
            id: 'regular-member',
            committees: [],
        });

        expect(result).toBe('forbidden');
    });

    it('returns not_found for member_signature or non-NDA Directus file UUIDs', async () => {
        dbSelectQueue = [[], []];

        const result = await realDirectusAssets.authorizeNdaDocumentAccess(VALID_MEMBER_SIG_UUID, {
            id: 'regular-member',
            committees: [],
        });

        expect(result).toBe('not_found');
    });

    it('allows owning member to access their own signed_document', async () => {
        dbSelectQueue = [[], [{ id: 10, userId: 'regular-member' }]];

        const result = await realDirectusAssets.authorizeNdaDocumentAccess(VALID_PRIVATE_NDA_UUID, {
            id: 'regular-member',
            committees: [],
        });

        expect(result).toBe('allowed');
    });

    it('allows member to access an NDA template assigned to them, and blocks unassigned templates', async () => {
        // Assigned template: template matches, signature not matched by signed_document, assigned check matches
        dbSelectQueue = [[{ id: 5 }], [], [{ id: 99 }]];
        const allowed = await realDirectusAssets.authorizeNdaDocumentAccess(VALID_PRIVATE_NDA_UUID, {
            id: 'regular-member',
            committees: [],
        });
        expect(allowed).toBe('allowed');

        // Unassigned template: template matches, no signature assigned to this member
        dbSelectQueue = [[{ id: 5 }], [], []];
        const forbidden = await realDirectusAssets.authorizeNdaDocumentAccess(VALID_PRIVATE_NDA_UUID, {
            id: 'other-member',
            committees: [],
        });
        expect(forbidden).toBe('forbidden');
    });

    it('allows ICT / NDA beheer user to access any NDA document', async () => {
        dbSelectQueue = [[], [{ id: 10, userId: 'other-user' }]];

        const result = await realDirectusAssets.authorizeNdaDocumentAccess(VALID_PRIVATE_NDA_UUID, {
            id: 'ict-admin',
            committees: [{ id: 1, name: 'ICT', azure_group_id: COMMITTEES.ICT, is_leader: true }],
        });

        expect(result).toBe('allowed');
    });
});

describe('sanitizeAssetParams and preset whitelist', () => {
    it('ignores arbitrary width, height, quality, fit, format and unknown preset values', () => {
        const params = new URLSearchParams({
            width: '800',
            height: '600',
            quality: '85',
            fit: 'cover',
            format: 'webp',
            withoutEnlargement: 'true',
            key: 'custom',
            evil: '1',
        });

        expect(realDirectusAssets.sanitizeAssetParams(params).toString()).toBe('');

        for (const unknown of ['ultra-8k', 'card', 'detail', 'hero', 'thumb']) {
            expect(
                realDirectusAssets.sanitizeAssetParams(new URLSearchParams({ preset: unknown })).toString()
            ).toBe('');
        }
    });

    it('maps only the 3 whitelisted presets to fixed Directus WebP transform parameters', () => {
        const expected = [
            ['avatar', 'width=160&quality=80&format=webp&withoutEnlargement=true'],
            ['mobile', 'width=1280&quality=82&format=webp&withoutEnlargement=true'],
            ['blur', 'width=400&quality=75&format=webp&withoutEnlargement=true'],
        ] as const;

        for (const [preset, query] of expected) {
            const result = realDirectusAssets.sanitizeAssetParams(
                new URLSearchParams({ preset, width: '50', quality: '10' })
            );
            expect(result.toString()).toBe(query);
        }
    });

    it('preserves download and skips transform parameters when download is requested', () => {
        const result = realDirectusAssets.sanitizeAssetParams(
            new URLSearchParams({ preset: 'mobile', download: '' })
        );
        expect(result.toString()).toBe('download=');
    });

    it('identifies oversized raster cap candidates and excludes WebP, GIF, SVG, PDF and video', () => {
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/jpeg')).toBe(true);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/png; charset=binary')).toBe(true);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/tiff')).toBe(true);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/bmp')).toBe(true);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/webp')).toBe(false);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/gif')).toBe(false);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('image/svg+xml')).toBe(false);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('application/pdf')).toBe(false);
        expect(realDirectusAssets.isOversizedRasterCapCandidate('video/mp4')).toBe(false);
    });
});

describe('GET /api/nda/document/[id]', () => {
    const fetchMock = mock(async () => {
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' },
        });
    });

    beforeEach(() => {
        currentSession = null;
        ndaAccessByKey = new Map();
        process.env.INTERNAL_DIRECTUS_URL = 'http://directus-internal:8055';
        process.env.DIRECTUS_STATIC_TOKEN = 'test-directus-token';
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        fetchMock.mockClear();
        mockLogInternalError.mockClear();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        if (originalDirectusUrl === undefined) {
            delete process.env.INTERNAL_DIRECTUS_URL;
        } else {
            process.env.INTERNAL_DIRECTUS_URL = originalDirectusUrl;
        }
        if (originalDirectusToken === undefined) {
            delete process.env.DIRECTUS_STATIC_TOKEN;
        } else {
            process.env.DIRECTUS_STATIC_TOKEN = originalDirectusToken;
        }
    });

    it('returns 401 when unauthenticated without contacting Directus', async () => {
        const req = makeNextRequest(`http://localhost:3000/api/nda/document/${VALID_PRIVATE_NDA_UUID}`);
        const res = await getNdaDocumentRoute(req, {
            params: Promise.resolve({ id: VALID_PRIVATE_NDA_UUID }),
        });

        expect(res.status).toBe(401);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid UUIDs', async () => {
        currentSession = { user: { id: 'user-1', email: 'a@salvemundi.nl' } };
        const req = makeNextRequest('http://localhost:3000/api/nda/document/not-a-uuid');
        const res = await getNdaDocumentRoute(req, {
            params: Promise.resolve({ id: 'not-a-uuid' }),
        });

        expect(res.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns 404 when authenticated user requests a non-NDA Directus file UUID', async () => {
        currentSession = { user: { id: 'user-1', email: 'a@salvemundi.nl' } };
        ndaAccessByKey.set(`user-1:${VALID_NON_NDA_UUID}`, 'not_found');

        const req = makeNextRequest(`http://localhost:3000/api/nda/document/${VALID_NON_NDA_UUID}`);
        const res = await getNdaDocumentRoute(req, {
            params: Promise.resolve({ id: VALID_NON_NDA_UUID }),
        });

        expect(res.status).toBe(404);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns 403 when authenticated user is not authorized for that NDA document', async () => {
        currentSession = { user: { id: 'user-2', email: 'b@salvemundi.nl' } };
        ndaAccessByKey.set(`user-2:${VALID_PRIVATE_NDA_UUID}`, 'forbidden');

        const req = makeNextRequest(`http://localhost:3000/api/nda/document/${VALID_PRIVATE_NDA_UUID}`);
        const res = await getNdaDocumentRoute(req, {
            params: Promise.resolve({ id: VALID_PRIVATE_NDA_UUID }),
        });

        expect(res.status).toBe(403);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns 200 with PDF-viewer-compatible CSP (no sandbox) for allowlisted inline PDFs', async () => {
        currentSession = { user: { id: 'user-owner', email: 'owner@salvemundi.nl' } };
        ndaAccessByKey.set(`user-owner:${VALID_PRIVATE_NDA_UUID}`, 'allowed');

        const req = makeNextRequest(`http://localhost:3000/api/nda/document/${VALID_PRIVATE_NDA_UUID}`);
        const res = await getNdaDocumentRoute(req, {
            params: Promise.resolve({ id: VALID_PRIVATE_NDA_UUID }),
        });

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/pdf');
        expect(res.headers.get('content-disposition')).toBe(
            `inline; filename="nda-${VALID_PRIVATE_NDA_UUID}.pdf"`
        );
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'self'");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('forces attachment + sandbox CSP for non-allowlisted MIME types', async () => {
        currentSession = { user: { id: 'user-owner', email: 'owner@salvemundi.nl' } };
        ndaAccessByKey.set(`user-owner:${VALID_PRIVATE_NDA_UUID}`, 'allowed');
        globalThis.fetch = (async () =>
            new Response('<html><script>alert(1)</script></html>', {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
            })) as unknown as typeof fetch;

        const req = makeNextRequest(`http://localhost:3000/api/nda/document/${VALID_PRIVATE_NDA_UUID}`);
        const res = await getNdaDocumentRoute(req, {
            params: Promise.resolve({ id: VALID_PRIVATE_NDA_UUID }),
        });

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/octet-stream');
        expect(res.headers.get('content-disposition')).toBe(
            `attachment; filename="nda-${VALID_PRIVATE_NDA_UUID}.bin"`
        );
        expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    });
});

describe('GET /api/assets/[id]', () => {
    const fetchMock = mock(async (_url: string) => {
        return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
        });
    });

    beforeEach(() => {
        privateAssetIds = new Set([VALID_PRIVATE_NDA_UUID, VALID_MEMBER_SIG_UUID]);
        privateAssetCheckShouldThrow = false;
        process.env.INTERNAL_DIRECTUS_URL = 'http://directus-internal:8055';
        process.env.DIRECTUS_STATIC_TOKEN = 'test-directus-token';
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        fetchMock.mockClear();
        mockIsPrivateDirectusAsset.mockClear();
        mockLogInternalError.mockClear();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        if (originalDirectusUrl === undefined) {
            delete process.env.INTERNAL_DIRECTUS_URL;
        } else {
            process.env.INTERNAL_DIRECTUS_URL = originalDirectusUrl;
        }
        if (originalDirectusToken === undefined) {
            delete process.env.DIRECTUS_STATIC_TOKEN;
        } else {
            process.env.DIRECTUS_STATIC_TOKEN = originalDirectusToken;
        }
    });

    it('blocks private/NDA assets and member signatures with 404 without contacting Directus', async () => {
        for (const privateId of [VALID_PRIVATE_NDA_UUID, VALID_MEMBER_SIG_UUID]) {
            const req = makeNextRequest(`http://localhost:3000/api/assets/${privateId}`);
            const res = await getPublicAssetRoute(req, {
                params: Promise.resolve({ id: privateId }),
            });
            expect(res.status).toBe(404);
        }
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fails closed with 500 without contacting Directus when private asset DB check throws', async () => {
        privateAssetCheckShouldThrow = true;
        const req = makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}`);
        const res = await getPublicAssetRoute(req, {
            params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
        });

        expect(res.status).toBe(500);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('maps explicit whitelisted preset directly in a single GET without HEAD', async () => {
        const req = makeNextRequest(
            `http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}?preset=mobile&width=123&evil=1`
        );
        const res = await getPublicAssetRoute(req, {
            params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
        });

        expect(res.status).toBe(200);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0]?.[0] ?? '')).toBe(
            `http://directus-internal:8055/assets/${VALID_PUBLIC_UUID}?width=1280&quality=82&format=webp&withoutEnlargement=true`
        );
    });

    it('uses a single GET with zero HEAD calls for normal images, WebP, GIF, PDF and video', async () => {
        for (const contentType of ['image/png', 'image/webp', 'image/gif', 'application/pdf', 'video/mp4']) {
            const customFetch = mock(async (_url: string, _init?: RequestInit) => {
                return new Response(new Uint8Array([0x01, 0x02, 0x03, 0x04]), {
                    status: 200,
                    headers: {
                        'Content-Type': contentType,
                        'Content-Length': '4',
                    },
                });
            });
            globalThis.fetch = customFetch as unknown as typeof fetch;

            const req = makeNextRequest(
                `http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}?width=600&quality=95&evil=1`
            );
            const res = await getPublicAssetRoute(req, {
                params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
            });

            expect(res.status).toBe(200);
            expect(res.headers.get('content-type')).toBe(contentType);
            expect(customFetch).toHaveBeenCalledTimes(1);
            expect(String(customFetch.mock.calls[0]?.[0] ?? '')).toBe(
                `http://directus-internal:8055/assets/${VALID_PUBLIC_UUID}`
            );
            expect(customFetch.mock.calls[0]?.[1]?.method).toBeUndefined();
        }
    });

    it('cancels raw stream and fetches 2560px WebP cap for oversized JPEG/PNG > 4 MB', async () => {
        let rawCancelled = false;
        const rawStream = new ReadableStream<Uint8Array>({
            cancel() {
                rawCancelled = true;
            },
        });
        const customFetch = mock(async (url: string) => {
            if (!url.includes('?')) {
                return new Response(rawStream, {
                    status: 200,
                    headers: {
                        'Content-Type': 'image/jpeg',
                        'Content-Length': String(29 * 1024 * 1024),
                    },
                });
            }
            return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
                status: 200,
                headers: {
                    'Content-Type': 'image/webp',
                    'Content-Length': '4',
                },
            });
        });
        globalThis.fetch = customFetch as unknown as typeof fetch;

        const req = makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}`);
        const res = await getPublicAssetRoute(req, {
            params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
        });

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/webp');
        expect(rawCancelled).toBe(true);
        expect(customFetch).toHaveBeenCalledTimes(2);
        expect(String(customFetch.mock.calls[1]?.[0] ?? '')).toBe(
            `http://directus-internal:8055/assets/${VALID_PUBLIC_UUID}?width=2560&quality=90&format=webp&withoutEnlargement=true`
        );
    });

    it('handles Directus 400 on transform with safe fallback <= 25 MB and 413 when > 25 MB', async () => {
        const directus400 = JSON.stringify({
            errors: [{ message: 'Illegal asset transformation.', extensions: { code: 'ILLEGAL_ASSET_TRANSFORMATION' } }],
        });

        const fallbackAllowedFetch = mock(async (url: string) => {
            if (url.includes('?')) {
                return new Response(directus400, { status: 400, headers: { 'Content-Type': 'application/json' } });
            }
            return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
                status: 200,
                headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '3' },
            });
        });
        globalThis.fetch = fallbackAllowedFetch as unknown as typeof fetch;

        const okRes = await getPublicAssetRoute(
            makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}?preset=mobile`),
            { params: Promise.resolve({ id: VALID_PUBLIC_UUID }) }
        );
        expect(okRes.status).toBe(200);
        expect(okRes.headers.get('content-type')).toBe('image/jpeg');

        const tooLargeFetch = mock(async (url: string) => {
            if (url.includes('?')) {
                return new Response(directus400, { status: 400, headers: { 'Content-Type': 'application/json' } });
            }
            return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
                status: 200,
                headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(29 * 1024 * 1024) },
            });
        });
        globalThis.fetch = tooLargeFetch as unknown as typeof fetch;

        const largeRes = await getPublicAssetRoute(
            makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}?preset=mobile`),
            { params: Promise.resolve({ id: VALID_PUBLIC_UUID }) }
        );
        expect(largeRes.status).toBe(413);
        expect(largeRes.headers.get('cache-control')).toBe('no-store');

        const fallbackErrorFetch = mock(async (url: string) => {
            if (url.includes('?')) {
                return new Response(directus400, { status: 400, headers: { 'Content-Type': 'application/json' } });
            }
            return new Response('Bad Request', { status: 400 });
        });
        globalThis.fetch = fallbackErrorFetch as unknown as typeof fetch;

        const unprocessableRes = await getPublicAssetRoute(
            makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}?preset=mobile`),
            { params: Promise.resolve({ id: VALID_PUBLIC_UUID }) }
        );
        expect(unprocessableRes.status).toBe(422);
        expect(unprocessableRes.headers.get('cache-control')).toBe('no-store');
    });

    it('does not retry on TimeoutError, returns 504 with Cache-Control: no-store, and sets no-store on 502', async () => {
        const timeoutFetch = mock(async () => {
            const err = new Error('The operation timed out');
            err.name = 'TimeoutError';
            throw err;
        });
        globalThis.fetch = timeoutFetch as unknown as typeof fetch;

        const timeoutRes = await getPublicAssetRoute(
            makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}?preset=mobile`),
            { params: Promise.resolve({ id: VALID_PUBLIC_UUID }) }
        );
        expect(timeoutRes.status).toBe(504);
        expect(timeoutRes.headers.get('cache-control')).toBe('no-store');
        expect(timeoutFetch).toHaveBeenCalledTimes(1);

        const upstreamForbiddenFetch = mock(async () => new Response('Forbidden', { status: 403 }));
        globalThis.fetch = upstreamForbiddenFetch as unknown as typeof fetch;

        const badGatewayRes = await getPublicAssetRoute(
            makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}`),
            { params: Promise.resolve({ id: VALID_PUBLIC_UUID }) }
        );
        expect(badGatewayRes.status).toBe(502);
        expect(badGatewayRes.headers.get('cache-control')).toBe('no-store');
    });

    it('rasterizes SVG to PNG via sharp in a single upstream GET', async () => {
        const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#5A3761"/></svg>');
        const svgFetch = mock(async () => {
            return new Response(svgBytes, {
                status: 200,
                headers: { 'Content-Type': 'image/svg+xml' },
            });
        });
        globalThis.fetch = svgFetch as unknown as typeof fetch;

        const req = makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}`);
        const res = await getPublicAssetRoute(req, {
            params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
        });

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/png');
        expect(svgFetch).toHaveBeenCalledTimes(1);
    });

    it('fails closed with 500 when INTERNAL_DIRECTUS_URL is missing', async () => {
        delete process.env.INTERNAL_DIRECTUS_URL;
        const req = makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}`);
        const res = await getPublicAssetRoute(req, {
            params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
        });

        expect(res.status).toBe(500);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns a generic 500 without leaking internal error messages on upstream failure', async () => {
        globalThis.fetch = (async () => {
            throw new Error('ECONNREFUSED http://directus-internal:8055 secret-detail');
        }) as unknown as typeof fetch;

        const req = makeNextRequest(`http://localhost:3000/api/assets/${VALID_PUBLIC_UUID}`);
        const res = await getPublicAssetRoute(req, {
            params: Promise.resolve({ id: VALID_PUBLIC_UUID }),
        });

        expect(res.status).toBe(500);
        const text = await res.text();
        expect(text).toBe('Asset fetch failed');
        expect(text).not.toContain('directus-internal');
        expect(text).not.toContain('secret-detail');
    });
});
