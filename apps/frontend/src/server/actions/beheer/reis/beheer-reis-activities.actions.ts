'use server';

import { z } from 'zod';
import { revalidateTag, revalidatePath } from 'next/cache';
import {
    createTripActivityInputSchema,
    updateTripActivityInputSchema,
} from '@salvemundi/validations';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import {
    createTripActivityDb,
    updateTripActivityDb,
    deleteTripActivityDb,
} from '@/server/internal/reis/reis-activity-db.utils';
import { safeConsoleError } from '@/server/utils/logger';
import { uploadToDirectus } from '@/server/utils/media';

type TripActivityActionResult = {
    success: boolean;
    error?: string;
    fieldErrors?: ActionFieldErrors;
    initialData?: { [key: string]: unknown };
};

function revalidateTripActivities(tagMode: 'max' | 'default' = 'max'): void {
    revalidateTag('trip_activities', tagMode);
    revalidatePath('/beheer/reis');
    revalidatePath('/beheer/reis/instellingen');
    revalidatePath('/beheer/reis/activiteiten');
    revalidatePath('/reis');
}

async function handleImageUpload(formData: FormData): Promise<string | null> {
    const file = formData.get('image_file') as File | null;
    if (!file || file.size === 0) return null;

    const uploadResult = await uploadToDirectus(file);
    if (!uploadResult.success) {
        safeConsoleError('[trip-activities.actions.ts][handleImageUpload] Upload failed:', uploadResult.error);
        return null;
    }

    return uploadResult.id;
}

function parseTripActivityFormData(formData: FormData, newImageId: string | null, isUpdate: boolean) {
    const maxParticipantsEntry = formData.get('max_participants');
    const maxParticipantsRaw = typeof maxParticipantsEntry === 'string' ? maxParticipantsEntry.trim() : '';
    const maxSelectionsEntry = formData.get('max_selections');
    const maxSelectionsRaw = typeof maxSelectionsEntry === 'string' ? maxSelectionsEntry.trim() : '';
    const priceEntry = formData.get('price');
    const priceRaw = typeof priceEntry === 'string' ? priceEntry.trim() : '';
    const displayOrderEntry = formData.get('display_order');
    const displayOrderRaw = typeof displayOrderEntry === 'string' ? displayOrderEntry.trim() : '';
    const tripIdRaw = formData.get('trip_id');

    return {
        name: ((formData.get('name') as string | null) ?? '').trim(),
        description: (formData.get('description') as string | null) || null,
        price: priceRaw === '' ? 0 : Number(priceRaw),
        is_active: formData.get('is_active') === 'on' || formData.get('is_active') === 'true',
        display_order: displayOrderRaw === '' ? 0 : Number(displayOrderRaw),
        max_participants: maxParticipantsRaw === '' ? null : Number(maxParticipantsRaw),
        max_selections: maxSelectionsRaw === '' ? null : Number(maxSelectionsRaw),
        trip_id: tripIdRaw && tripIdRaw !== '' ? parseInt(tripIdRaw as string, 10) : isUpdate ? undefined : null,
        image: newImageId || (formData.get('existing_image_id') as string) || null,
        options: (() => {
            try {
                const opts = formData.get('options');
                if (isUpdate) {
                    return opts ? (JSON.parse(opts as string) as unknown[]) : undefined;
                }
                return JSON.parse((opts as string) || '[]') as unknown[];
            } catch {
                return isUpdate ? undefined : [];
            }
        })(),
    };
}

const executeCreateTripActivity = withBeheerAction<FormData, FormData, TripActivityActionResult>({
    actionName: 'beheer-reis-activities.createTripActivity',
    feature: 'reis',
    fallbackErrorMessage: 'Aanmaken van reisactiviteit mislukt.',
    audit: { action: 'reis.activity.created' },
    handler: async (formData, ctx) => {
        const newImageId = await handleImageUpload(formData);
        const rawData = parseTripActivityFormData(formData, newImageId, false);

        const validated = createTripActivityInputSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                error: 'Sommige velden zijn niet correct ingevuld. Controleer het formulier.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                success: false,
                initialData: rawData,
            };
        }

        const newId = await createTripActivityDb(validated.data);
        if (!newId) throw new Error('Database insert failed');

        ctx.setAudit({
            resource: { type: 'trip_activity', id: String(newId), label: validated.data.name },
            after: {
                name: validated.data.name,
                price: validated.data.price,
                is_active: validated.data.is_active,
                display_order: validated.data.display_order,
                max_participants: validated.data.max_participants ?? null,
                trip_id: validated.data.trip_id ?? null,
            },
        });

        revalidateTripActivities();
        return { success: true };
    },
});

export async function createTripActivity(formData: FormData): Promise<TripActivityActionResult> {
    return executeCreateTripActivity(formData);
}

const executeUpdateTripActivity = withBeheerAction<FormData, FormData, TripActivityActionResult>({
    actionName: 'beheer-reis-activities.updateTripActivity',
    feature: 'reis',
    fallbackErrorMessage: 'Bijwerken van reisactiviteit mislukt.',
    audit: { action: 'reis.activity.updated' },
    handler: async (formData, ctx) => {
        const id = parseInt(formData.get('id') as string);
        if (!id) {
            return { success: false, error: 'Geen ID gevonden voor update' };
        }

        const newImageId = await handleImageUpload(formData);
        const rawData = parseTripActivityFormData(formData, newImageId, true);

        const validated = updateTripActivityInputSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                error: 'Sommige velden zijn niet correct ingevuld. Controleer het formulier.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                success: false,
                initialData: rawData,
            };
        }

        const success = await updateTripActivityDb(id, validated.data);
        if (!success) throw new Error('Database update failed');

        ctx.setAudit({
            resource: { type: 'trip_activity', id: String(id), label: validated.data.name ?? `Reisactiviteit #${id}` },
            after: {
                ...(validated.data.name !== undefined && { name: validated.data.name }),
                ...(validated.data.price !== undefined && { price: validated.data.price }),
                ...(validated.data.is_active !== undefined && { is_active: validated.data.is_active }),
                ...(validated.data.display_order !== undefined && { display_order: validated.data.display_order }),
                ...(validated.data.max_participants !== undefined && { max_participants: validated.data.max_participants }),
                ...(validated.data.trip_id !== undefined && { trip_id: validated.data.trip_id }),
            },
        });

        revalidateTripActivities();
        return { success: true };
    },
});

export async function updateTripActivity(formData: FormData): Promise<TripActivityActionResult> {
    return executeUpdateTripActivity(formData);
}

const executeDeleteTripActivity = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-reis-activities.deleteTripActivity',
    feature: 'reis',
    fallbackErrorMessage: 'Verwijderen van reisactiviteit mislukt.',
    audit: { action: 'reis.activity.deleted' },
    handler: async (id, ctx) => {
        const success = await deleteTripActivityDb(id);
        if (!success) throw new Error('Database delete failed');

        ctx.setAudit({
            resource: { type: 'trip_activity', id: String(id), label: `Reisactiviteit #${id}` },
        });

        revalidateTripActivities('default');
        return { success: true };
    },
});

export async function deleteTripActivity(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteTripActivity(id);
}
