'use server';

import { z } from 'zod';
import 'server-only';
import { revalidatePath } from 'next/cache';
import { introConfidantFormSchema, type IntroConfidant } from '@salvemundi/validations/schema/intro.zod';
import { getIntroConfidantsInternal } from '@/server/queries/intro/beheer-intro.queries';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { uploadFormDataFile } from '@/server/utils/media';

export async function getIntroConfidants(): Promise<IntroConfidant[]> {
    await requireBeheerFeature('intro');
    return getIntroConfidantsInternal();
}

const executeUploadIntroConfidantImage = withBeheerAction<
    FormData,
    FormData,
    { success: true; data: string } | { success: false; error: string }
>({
    actionName: 'beheer-intro-confidants.uploadIntroConfidantImage',
    feature: 'intro',
    fallbackErrorMessage: 'Uploaden van afbeelding mislukt.',
    audit: { action: 'intro.confidant.image_uploaded' },
    handler: async (formData, ctx) => {
        const file = formData.get('image') as File | null;
        const result = await uploadFormDataFile(formData, 'image', 'image');
        if (!result.success) return result;

        ctx.setAudit({
            resource: { type: 'intro_confidant_image', id: result.data, label: file?.name || result.data },
            after: {
                asset_id: result.data,
                file_name: file?.name ?? null,
                file_size: file?.size ?? null,
            },
        });
        return result;
    },
});

export async function uploadIntroConfidantImage(
    formData: FormData
): Promise<{ success: true; data: string } | { success: false; error: string }> {
    return executeUploadIntroConfidantImage(formData);
}

type UpsertConfidantResult = {
    success: boolean;
    data?: IntroConfidant;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

const executeUpsertIntroConfidant = withBeheerAction<
    Partial<IntroConfidant>,
    Partial<IntroConfidant>,
    UpsertConfidantResult
>({
    actionName: 'beheer-intro-confidants.upsertIntroConfidant',
    feature: 'intro',
    fallbackErrorMessage: 'Opslaan mislukt.',
    audit: { action: 'intro.confidant.saved' },
    handler: async (item, ctx) => {
        const sanitized = Object.fromEntries(
            Object.entries(item).map(([key, value]) => [key, (value as unknown) === '' ? undefined : value])
        );

        const validated = introConfidantFormSchema.safeParse(sanitized);
        if (!validated.success) {
            const fieldErrors = z.flattenError(validated.error).fieldErrors;
            return {
                success: false,
                error: `Validatie mislukt: ${Object.keys(fieldErrors).join(', ')}`,
                fieldErrors,
            };
        }

        const rest = validated.data;
        const id = item.id ? Number(item.id) : undefined;

        let result: typeof schema.intro_confidants.$inferSelect;
        if (id) {
            const updated = await db
                .update(schema.intro_confidants)
                .set(rest)
                .where(eq(schema.intro_confidants.id, id))
                .returning();
            result = updated[0];
        } else {
            const inserted = await db.insert(schema.intro_confidants).values(rest).returning();
            result = inserted[0];
        }

        ctx.setAudit({
            resource: {
                type: 'intro_confidant',
                id: String(result.id),
                label: result.name || `Vertrouwenspersoon #${result.id}`,
            },
            after: {
                name: result.name,
                sort_order: result.sort_order ?? 0,
                is_active: result.is_active ?? true,
                has_image: Boolean(result.image),
            },
            metadata: { mode: id ? 'update' : 'create' },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/qr-code');
        return {
            success: true,
            data: {
                id: Number(result.id),
                name: result.name || '',
                email: result.email || null,
                phone_number: result.phone_number || null,
                image: result.image || null,
                bio: result.bio || null,
                sort_order: result.sort_order ?? 0,
                is_active: result.is_active ?? true,
            },
        };
    },
});

export async function upsertIntroConfidant(item: Partial<IntroConfidant>): Promise<UpsertConfidantResult> {
    return executeUpsertIntroConfidant(item);
}

const executeDeleteIntroConfidant = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-confidants.deleteIntroConfidant',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.confidant.deleted' },
    handler: async (id, ctx) => {
        const existing = await db
            .select({ name: schema.intro_confidants.name })
            .from(schema.intro_confidants)
            .where(eq(schema.intro_confidants.id, id))
            .limit(1);

        await db.delete(schema.intro_confidants).where(eq(schema.intro_confidants.id, id));

        ctx.setAudit({
            resource: {
                type: 'intro_confidant',
                id: String(id),
                label: existing[0]?.name || `Vertrouwenspersoon #${id}`,
            },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/qr-code');
        return { success: true };
    },
});

export async function deleteIntroConfidant(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteIntroConfidant(id);
}
