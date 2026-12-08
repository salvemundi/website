'use server';

import 'server-only';
import { revalidatePath, revalidateTag } from 'next/cache';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import { eq, sql } from 'drizzle-orm';
import {
    introGalleryReorderSchema,
    introGalleryUpdateSchema,
    type IntroGalleryItem,
} from '@salvemundi/validations/schema/intro.zod';
import { getIntroGalleryInternal } from '@/server/queries/intro/beheer-intro.queries';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { uploadFormDataFile } from '@/server/utils/media';

const altInputSchema = z.string().trim().max(255).nullable().optional();

function revalidateIntroGallery(): void {
    revalidateTag('intro_gallery', 'max');
    revalidatePath('/intro');
    revalidatePath('/beheer/intro');
}

export async function getIntroGallery(): Promise<IntroGalleryItem[]> {
    await requireBeheerFeature('intro');
    return getIntroGalleryInternal();
}

const executeUploadIntroGalleryImage = withBeheerAction<
    FormData,
    FormData,
    { success: true; data: IntroGalleryItem } | { success: false; error: string }
>({
    actionName: 'beheer-intro-gallery.uploadIntroGalleryImage',
    feature: 'intro',
    fallbackErrorMessage: 'Opslaan van sfeerfoto mislukt.',
    audit: { action: 'intro.gallery.uploaded' },
    handler: async (formData, ctx) => {
        const rawAlt = formData.get('alt');
        const normalizedAlt = typeof rawAlt === 'string' && rawAlt.trim().length > 0 ? rawAlt.trim() : null;
        const altParsed = altInputSchema.safeParse(normalizedAlt);
        if (!altParsed.success) {
            return { success: false, error: 'Omschrijving mag maximaal 255 tekens bevatten.' };
        }

        const file = formData.get('image') as File | null;
        const uploadResult = await uploadFormDataFile(formData, 'image', 'image');
        if (!uploadResult.success) {
            return uploadResult;
        }

        const maxRows = await db
            .select({ maxSort: sql<number>`coalesce(max(${schema.intro_gallery.sort_order}), -1)::int` })
            .from(schema.intro_gallery);
        const nextSort = (maxRows[0]?.maxSort ?? -1) + 1;

        const inserted = await db
            .insert(schema.intro_gallery)
            .values({
                image: uploadResult.data,
                alt: altParsed.data ?? null,
                sort_order: nextSort,
            })
            .returning();

        const created = inserted.at(0);
        if (!created) {
            return { success: false, error: 'Opslaan van sfeerfoto mislukt.' };
        }

        ctx.setAudit({
            resource: { type: 'intro_gallery_item', id: String(created.id), label: created.alt || `Sfeerfoto #${created.id}` },
            after: {
                asset_id: uploadResult.data,
                alt: created.alt,
                sort_order: nextSort,
                file_name: file?.name ?? null,
                file_size: file?.size ?? null,
            },
        });

        revalidateIntroGallery();
        return { success: true, data: created };
    },
});

export async function uploadIntroGalleryImage(
    formData: FormData
): Promise<{ success: true; data: IntroGalleryItem } | { success: false; error: string }> {
    return executeUploadIntroGalleryImage(formData);
}

const executeUpdateIntroGalleryItem = withBeheerAction<
    { id: number; data: { alt?: string | null; sort_order?: number } },
    { id: number; data: { alt?: string | null; sort_order?: number } },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-intro-gallery.updateIntroGalleryItem',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken van sfeerfoto mislukt.',
    audit: { action: 'intro.gallery.updated' },
    handler: async ({ id, data }, ctx) => {
        const idParsed = z.coerce.number().int().positive().safeParse(id);
        if (!idParsed.success) {
            return { success: false, error: 'Ongeldig foto-ID.' };
        }

        const parsed = introGalleryUpdateSchema.safeParse(data);
        if (!parsed.success) {
            return { success: false, error: 'Ongeldige invoer voor sfeerfoto.' };
        }

        const updatePayload: { alt?: string | null; sort_order?: number } = {};
        if (parsed.data.alt !== undefined) {
            updatePayload.alt = parsed.data.alt && parsed.data.alt.length > 0 ? parsed.data.alt : null;
        }
        if (parsed.data.sort_order !== undefined) {
            updatePayload.sort_order = parsed.data.sort_order;
        }

        if (Object.keys(updatePayload).length === 0) {
            return { success: true };
        }

        await db
            .update(schema.intro_gallery)
            .set(updatePayload)
            .where(eq(schema.intro_gallery.id, idParsed.data));

        ctx.setAudit({
            resource: { type: 'intro_gallery_item', id: String(idParsed.data), label: `Sfeerfoto #${idParsed.data}` },
            after: updatePayload,
        });

        revalidateIntroGallery();
        return { success: true };
    },
});

export async function updateIntroGalleryItem(
    id: number,
    data: { alt?: string | null; sort_order?: number }
): Promise<{ success: boolean; error?: string }> {
    return executeUpdateIntroGalleryItem({ id, data });
}

const executeReorderIntroGalleryItems = withBeheerAction({
    actionName: 'beheer-intro-gallery.reorderIntroGalleryItems',
    feature: 'intro',
    schema: introGalleryReorderSchema,
    validationErrorMessage: 'Ongeldige volgorde opgegeven.',
    fallbackErrorMessage: 'Volgorde opslaan mislukt.',
    audit: { action: 'intro.gallery.reordered' },
    handler: async ({ orderedIds }, ctx): Promise<{ success: boolean; error?: string }> => {
        await db.transaction(async (tx) => {
            for (let index = 0; index < orderedIds.length; index++) {
                await tx
                    .update(schema.intro_gallery)
                    .set({ sort_order: index })
                    .where(eq(schema.intro_gallery.id, orderedIds[index]));
            }
        });

        ctx.setAudit({
            resource: { type: 'intro_gallery', id: 'order', label: 'Intro-sfeerfoto\'s' },
            after: { ordered_ids: orderedIds },
            metadata: { count: orderedIds.length },
        });

        revalidateIntroGallery();
        return { success: true };
    },
});

export async function reorderIntroGalleryItems(orderedIds: number[]): Promise<{ success: boolean; error?: string }> {
    return executeReorderIntroGalleryItems({ orderedIds });
}

const executeDeleteIntroGalleryItem = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-gallery.deleteIntroGalleryItem',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen van sfeerfoto mislukt.',
    audit: { action: 'intro.gallery.deleted' },
    handler: async (id, ctx) => {
        const idParsed = z.coerce.number().int().positive().safeParse(id);
        if (!idParsed.success) {
            return { success: false, error: 'Ongeldig foto-ID.' };
        }

        await db.delete(schema.intro_gallery).where(eq(schema.intro_gallery.id, idParsed.data));

        ctx.setAudit({
            resource: { type: 'intro_gallery_item', id: String(idParsed.data), label: `Sfeerfoto #${idParsed.data}` },
        });

        revalidateIntroGallery();
        return { success: true };
    },
});

export async function deleteIntroGalleryItem(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteIntroGalleryItem(id);
}
