import 'server-only';
import { db, schema } from '@salvemundi/db';
import { and, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import {
    IMAGE_ASSET_PRESETS,
    type ImageAssetPreset,
} from '@/lib/utils/image-utils';
import { canAccess } from '@/shared/lib/permissions';
import type { EnrichedUser } from '@/types/auth';

export const ASSET_ID_SCHEMA = z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
export const MAX_SVG_BYTES = 2 * 1024 * 1024;
export const MAX_SVG_INPUT_PIXELS = 4096 * 4096;
export const OVERSIZED_RASTER_CAP_BYTES = 4 * 1024 * 1024;

const OVERSIZED_RASTER_SOURCE_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/tiff',
    'image/bmp',
]);

export function isOversizedRasterCapCandidate(contentType: string | null | undefined): boolean {
    if (!contentType) return false;
    const normalized = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
    return OVERSIZED_RASTER_SOURCE_TYPES.has(normalized);
}

export function buildOversizedRasterCapParams(): URLSearchParams {
    const params = new URLSearchParams();
    params.set('width', '2560');
    params.set('quality', '90');
    params.set('format', 'webp');
    params.set('withoutEnlargement', 'true');
    return params;
}

export function parseContentLength(headerValue: string | null): number | null {
    if (!headerValue) return null;
    const parsed = Number.parseInt(headerValue, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function createBoundedPassThroughStream(
    source: ReadableStream<Uint8Array>,
    maxBytes: number
): ReadableStream<Uint8Array> {
    let total = 0;
    const limiter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk: Uint8Array, controller: TransformStreamDefaultController<Uint8Array>) {
            total += chunk.byteLength;
            if (total > maxBytes) {
                controller.error(new Error('Asset exceeds size limit'));
                return;
            }
            controller.enqueue(chunk);
        },
    });
    return source.pipeThrough(limiter);
}

export function resolveImageAssetPreset(raw: string | null | undefined): ImageAssetPreset | null {
    if (!raw) return null;
    const normalized = raw.trim().toLowerCase();
    for (const key of IMAGE_ASSET_PRESETS.keys()) {
        if (key === normalized) return key;
    }
    return null;
}

export function buildPresetTransformParams(preset: ImageAssetPreset): URLSearchParams {
    const config = IMAGE_ASSET_PRESETS.get(preset);
    const params = new URLSearchParams();
    if (!config) return params;
    params.set('width', String(config.width));
    params.set('quality', String(config.quality));
    params.set('format', config.format);
    params.set('withoutEnlargement', 'true');
    return params;
}

export function sanitizeAssetParams(searchParams: URLSearchParams): URLSearchParams {
    if (searchParams.has('download')) {
        const downloadParams = new URLSearchParams();
        downloadParams.set('download', '');
        return downloadParams;
    }

    const preset = resolveImageAssetPreset(searchParams.get('preset'));
    if (preset) {
        return buildPresetTransformParams(preset);
    }

    return new URLSearchParams();
}

/**
 * Returns true if the given Directus file UUID belongs to a private NDA record
 * (template PDF, signed NDA PDF, or handwritten member signature image).
 */
export async function isPrivateDirectusAsset(fileId: string): Promise<boolean> {
    const [templateMatch, signatureMatch] = await Promise.all([
        db
            .select({ id: schema.nda_templates.id })
            .from(schema.nda_templates)
            .where(eq(schema.nda_templates.document, fileId))
            .limit(1),
        db
            .select({ id: schema.nda_signatures.id })
            .from(schema.nda_signatures)
            .where(
                or(
                    eq(schema.nda_signatures.signed_document, fileId),
                    eq(schema.nda_signatures.member_signature, fileId)
                )
            )
            .limit(1),
    ]);

    return templateMatch.length > 0 || signatureMatch.length > 0;
}

export type NdaDocumentAccessResult = 'allowed' | 'forbidden' | 'not_found';

/**
 * Verifies that `fileId` is linked to an NDA template or signed NDA document
 * and that `user` is authorized to view/download it.
 */
export async function authorizeNdaDocumentAccess(
    fileId: string,
    user: Pick<EnrichedUser, 'id' | 'committees'>
): Promise<NdaDocumentAccessResult> {
    const [templateRows, signatureRows] = await Promise.all([
        db
            .select({ id: schema.nda_templates.id })
            .from(schema.nda_templates)
            .where(eq(schema.nda_templates.document, fileId))
            .limit(1),
        db
            .select({ id: schema.nda_signatures.id, userId: schema.nda_signatures.user_id })
            .from(schema.nda_signatures)
            .where(eq(schema.nda_signatures.signed_document, fileId))
            .limit(1),
    ]);

    const template = templateRows.at(0);
    const signature = signatureRows.at(0);

    if (!template && !signature) {
        return 'not_found';
    }

    if (canAccess(user.committees, 'nda')) {
        return 'allowed';
    }

    if (signature && signature.userId === user.id) {
        return 'allowed';
    }

    if (template) {
        const assignedRows = await db
            .select({ id: schema.nda_signatures.id })
            .from(schema.nda_signatures)
            .where(
                and(
                    eq(schema.nda_signatures.nda_template_id, template.id),
                    eq(schema.nda_signatures.user_id, user.id)
                )
            )
            .limit(1);

        if (assignedRows.length > 0) {
            return 'allowed';
        }
    }

    return 'forbidden';
}

export async function readBoundedResponseBuffer(
    res: Response,
    maxBytes: number
): Promise<Buffer | null> {
    const declaredLength = res.headers.get('content-length');
    if (declaredLength) {
        const parsed = Number.parseInt(declaredLength, 10);
        if (Number.isFinite(parsed) && parsed > maxBytes) {
            return null;
        }
    }

    if (!res.body) {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > maxBytes) return null;
        return Buffer.from(ab);
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
        for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            total += chunk.value.byteLength;
            if (total > maxBytes) {
                await reader.cancel();
                return null;
            }
            chunks.push(chunk.value);
        }
    } finally {
        reader.releaseLock();
    }

    return Buffer.concat(chunks, total);
}
