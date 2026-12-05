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
import { uploadFormDataFile } from '@/server/utils/media';
import { safeConsoleError } from '@/server/utils/logger';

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

export async function uploadIntroGalleryImage(
    formData: FormData
): Promise<{ success: true; data: IntroGalleryItem } | { success: false; error: string }> {
    await requireBeheerFeature('intro');

    const rawAlt = formData.get('alt');
    const normalizedAlt = typeof rawAlt === 'string' && rawAlt.trim().length > 0 ? rawAlt.trim() : null;
    const altParsed = altInputSchema.safeParse(normalizedAlt);
    if (!altParsed.success) {
        return { success: false, error: 'Omschrijving mag maximaal 255 tekens bevatten.' };
    }

    const uploadResult = await uploadFormDataFile(formData, 'image', 'image');
    if (!uploadResult.success) {
        return uploadResult;
    }

    try {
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

        revalidateIntroGallery();
        return { success: true, data: created };
    } catch (error: unknown) {
        safeConsoleError('[beheer-intro-gallery.actions.ts][uploadIntroGalleryImage] failed:', error);
        return { success: false, error: 'Opslaan van sfeerfoto mislukt.' };
    }
}

export async function updateIntroGalleryItem(
    id: number,
    data: { alt?: string | null; sort_order?: number }
): Promise<{ success: boolean; error?: string }> {
    await requireBeheerFeature('intro');

    const idParsed = z.coerce.number().int().positive().safeParse(id);
    if (!idParsed.success) {
        return { success: false, error: 'Ongeldig foto-ID.' };
    }

    const parsed = introGalleryUpdateSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: 'Ongeldige invoer voor sfeerfoto.' };
    }

    try {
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

        revalidateIntroGallery();
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[beheer-intro-gallery.actions.ts][updateIntroGalleryItem] failed:', error);
        return { success: false, error: 'Bijwerken van sfeerfoto mislukt.' };
    }
}

export async function reorderIntroGalleryItems(
    orderedIds: number[]
): Promise<{ success: boolean; error?: string }> {
    await requireBeheerFeature('intro');

    const parsed = introGalleryReorderSchema.safeParse({ orderedIds });
    if (!parsed.success) {
        return { success: false, error: 'Ongeldige volgorde opgegeven.' };
    }

    try {
        await db.transaction(async (tx) => {
            for (let index = 0; index < parsed.data.orderedIds.length; index++) {
                await tx
                    .update(schema.intro_gallery)
                    .set({ sort_order: index })
                    .where(eq(schema.intro_gallery.id, parsed.data.orderedIds[index]));
            }
        });

        revalidateIntroGallery();
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[beheer-intro-gallery.actions.ts][reorderIntroGalleryItems] failed:', error);
        return { success: false, error: 'Volgorde opslaan mislukt.' };
    }
}

export async function deleteIntroGalleryItem(
    id: number
): Promise<{ success: boolean; error?: string }> {
    await requireBeheerFeature('intro');

    const idParsed = z.coerce.number().int().positive().safeParse(id);
    if (!idParsed.success) {
        return { success: false, error: 'Ongeldig foto-ID.' };
    }

    try {
        await db
            .delete(schema.intro_gallery)
            .where(eq(schema.intro_gallery.id, idParsed.data));

        revalidateIntroGallery();
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[beheer-intro-gallery.actions.ts][deleteIntroGalleryItem] failed:', error);
        return { success: false, error: 'Verwijderen van sfeerfoto mislukt.' };
    }
}
