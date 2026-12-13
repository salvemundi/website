import 'server-only';
import { db, schema } from '@salvemundi/db';
import { and, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { canAccess } from '@/shared/lib/permissions';
import type { EnrichedUser } from '@/types/auth';

export const ASSET_ID_SCHEMA = z
    .string()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const MAX_ASSET_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_SVG_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_SVG_INPUT_PIXELS = 4096 * 4096;

const ALLOWED_FIT_VALUES = new Set(['cover', 'contain', 'inside', 'outside']);
const ALLOWED_FORMAT_VALUES = new Set(['auto', 'jpg', 'jpeg', 'png', 'webp', 'avif']);

function parseBoundedInt(raw: string, min: number, max: number): string | null {
    if (!/^\d+$/.test(raw)) return null;
    const value = Number.parseInt(raw, 10);
    if (!Number.isSafeInteger(value) || value < min || value > max) return null;
    return String(value);
}

export function sanitizeAssetParams(searchParams: URLSearchParams): URLSearchParams {
    const sanitized = new URLSearchParams();

    for (const [key, value] of searchParams.entries()) {
        switch (key) {
            case 'width':
            case 'height': {
                const bounded = parseBoundedInt(value, 1, 4096);
                if (bounded) sanitized.set(key, bounded);
                break;
            }
            case 'quality': {
                const bounded = parseBoundedInt(value, 1, 100);
                if (bounded) sanitized.set(key, bounded);
                break;
            }
            case 'fit': {
                const normalized = value.toLowerCase();
                if (ALLOWED_FIT_VALUES.has(normalized)) sanitized.set(key, normalized);
                break;
            }
            case 'format': {
                const normalized = value.toLowerCase();
                if (ALLOWED_FORMAT_VALUES.has(normalized)) sanitized.set(key, normalized);
                break;
            }
            case 'withoutEnlargement': {
                const normalized = value.toLowerCase();
                if (normalized === 'true' || normalized === 'false') {
                    sanitized.set(key, normalized);
                }
                break;
            }
            case 'download': {
                sanitized.set('download', '');
                break;
            }
            default:
                break;
        }
    }

    return sanitized;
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
