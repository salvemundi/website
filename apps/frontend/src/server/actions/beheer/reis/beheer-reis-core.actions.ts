'use server';

import { z } from 'zod';
import { revalidatePath, revalidateTag } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { getRedis } from '@/server/auth/redis-client';
import { FLAGS_CACHE_KEY, isAccEnvironment } from '@/lib/config/feature-flags';
import {
    createTripDb,
    updateTripDb,
    deleteTripDb,
    fetchFullTripsDb,
    fetchTripByIdDb,
} from '@/server/internal/reis/reis-trip-db.utils';
import { tripSchema, type Trip } from '@salvemundi/validations';
import { safeConsoleError } from '@/server/utils/logger';
import { uploadToDirectus } from '@/server/utils/media';
import { amsterdamToUTC } from '@/lib/utils/date-utils';

type CreateTripResult = {
    success: boolean;
    id?: number;
    error?: string;
    fieldErrors?: ActionFieldErrors;
    initialData?: Record<string, FormDataEntryValue>;
};

type UpdateTripResult = {
    success: boolean;
    error?: string;
    fieldErrors?: ActionFieldErrors;
    initialData?: Record<string, FormDataEntryValue>;
};

async function handleImageUpload(formData: FormData): Promise<string | null> {
    const file = formData.get('image_file') as File | null;
    if (!file || file.size === 0) return null;

    const uploadResult = await uploadToDirectus(file);
    if (!uploadResult.success) {
        safeConsoleError('[trip-core.actions.ts][handleImageUpload] Upload failed:', uploadResult.error);
        return null;
    }

    return uploadResult.id;
}

function parseTripFormData(rawData: Record<string, FormDataEntryValue>, newImageId: string | null, isUpdate: boolean) {
    return {
        name: rawData.name as string,
        description: (rawData.description as string) || null,
        registration_open: rawData.registration_open === 'on' || rawData.registration_open === 'true',
        is_bus_trip: rawData.is_bus_trip === 'on' || rawData.is_bus_trip === 'true',
        allow_final_payments: rawData.allow_final_payments === 'on' || rawData.allow_final_payments === 'true',
        allow_deposit_payments: rawData.allow_deposit_payments === 'on' || rawData.allow_deposit_payments === 'true',
        allow_group_selection: rawData.allow_group_selection === 'on' || rawData.allow_group_selection === 'true',
        show_group_members:
            'show_group_members' in rawData
                ? rawData.show_group_members === 'on' || rawData.show_group_members === 'true'
                : true,
        max_participants: parseInt(rawData.max_participants as string) || 0,
        max_crew: parseInt(rawData.max_crew as string) || null,
        base_price: parseFloat(rawData.base_price as string) || 0,
        crew_discount: parseFloat(rawData.crew_discount as string) || 0,
        deposit_amount: parseFloat(rawData.deposit_amount as string) || 0,
        start_date: rawData.start_date || null,
        registration_start_date: amsterdamToUTC(rawData.registration_start_date as string) || null,
        image: newImageId || (rawData[isUpdate ? 'existing_image_id' : 'image'] as string) || null,
        end_date: (rawData.end_date as string) || null,
        ...(isUpdate ? {} : { status: 'published' }),
    };
}

export async function getBeheerTrips(): Promise<Trip[]> {
    await requireBeheerFeature('reis');
    return fetchFullTripsDb();
}

export async function getBeheerTripById(id: number): Promise<Trip | null> {
    await requireBeheerFeature('reis');
    return fetchTripByIdDb(id);
}

const executeCreateTrip = withBeheerAction<FormData, FormData, CreateTripResult>({
    actionName: 'beheer-reis-core.createTrip',
    feature: 'reis',
    fallbackErrorMessage: 'Interne serverfout',
    audit: { action: 'reis.trip.created' },
    handler: async (formData, ctx) => {
        const newImageId = await handleImageUpload(formData);
        const rawData = Object.fromEntries(formData.entries());
        const data = parseTripFormData(rawData, newImageId, false);

        const validated = tripSchema.omit({ id: true }).safeParse(data);
        if (!validated.success) {
            return {
                success: false,
                error: 'Sommige velden zijn niet correct ingevuld.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                initialData: rawData,
            };
        }

        const rawImage = validated.data.image;
        const imageId: string | null = typeof rawImage === 'string' ? rawImage : null;
        const newId = await createTripDb({
            ...validated.data,
            image: imageId,
            base_price: String(validated.data.base_price),
            crew_discount: String(validated.data.crew_discount),
            deposit_amount: String(validated.data.deposit_amount),
        });
        if (!newId) throw new Error('Database insert failed');

        ctx.setAudit({
            resource: { type: 'trip', id: String(newId), label: validated.data.name },
            after: validated.data,
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/instellingen');
        revalidatePath('/beheer/reis/activiteiten');
        revalidatePath('/beheer/reis/indeling');
        revalidatePath('/reis');

        return { success: true, id: newId };
    },
});

export async function createTrip(_prevState: unknown, formData: FormData): Promise<CreateTripResult> {
    return executeCreateTrip(formData);
}

const executeUpdateTrip = withBeheerAction<FormData, FormData, UpdateTripResult>({
    actionName: 'beheer-reis-core.updateTrip',
    feature: 'reis',
    fallbackErrorMessage: 'Interne serverfout',
    audit: { action: 'reis.trip.updated' },
    handler: async (formData, ctx) => {
        const id = parseInt(formData.get('id') as string);
        if (!id) {
            return { success: false, error: 'Geen ID gevonden voor update' };
        }

        const newImageId = await handleImageUpload(formData);
        const rawData = Object.fromEntries(formData.entries());
        const data = parseTripFormData(rawData, newImageId, true);

        const validated = tripSchema.omit({ id: true }).partial().safeParse(data);
        if (!validated.success) {
            return {
                success: false,
                error: 'Sommige velden zijn niet correct ingevuld.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                initialData: rawData,
            };
        }

        const rawImageUpdate = validated.data.image;
        const imageIdUpdate: string | null = typeof rawImageUpdate === 'string' ? rawImageUpdate : null;
        const existing = await fetchTripByIdDb(id);
        const success = await updateTripDb(id, {
            ...validated.data,
            image: imageIdUpdate,
            base_price: validated.data.base_price !== undefined ? String(validated.data.base_price) : undefined,
            crew_discount: validated.data.crew_discount !== undefined ? String(validated.data.crew_discount) : undefined,
            deposit_amount:
                validated.data.deposit_amount !== undefined ? String(validated.data.deposit_amount) : undefined,
        });
        if (!success) throw new Error('Database update failed');

        ctx.setAudit({
            resource: {
                type: 'trip',
                id: String(id),
                label: validated.data.name ?? existing?.name ?? `Reis #${id}`,
            },
            before: existing
                ? {
                    name: existing.name,
                    description: existing.description,
                    registration_open: existing.registration_open,
                    is_bus_trip: existing.is_bus_trip,
                    allow_final_payments: existing.allow_final_payments,
                    allow_deposit_payments: existing.allow_deposit_payments,
                    allow_group_selection: existing.allow_group_selection,
                    show_group_members: existing.show_group_members,
                    max_participants: existing.max_participants,
                    max_crew: existing.max_crew,
                    base_price: existing.base_price,
                    crew_discount: existing.crew_discount,
                    deposit_amount: existing.deposit_amount,
                    start_date: existing.start_date,
                    registration_start_date: existing.registration_start_date,
                    image: existing.image,
                    end_date: existing.end_date,
                }
                : undefined,
            after: validated.data,
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/instellingen');
        revalidatePath('/beheer/reis/activiteiten');
        revalidatePath('/beheer/reis/indeling');
        revalidatePath('/reis');

        return { success: true };
    },
});

export async function updateTrip(_prevState: unknown, formData: FormData): Promise<UpdateTripResult> {
    return executeUpdateTrip(formData);
}

const executeDeleteTrip = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-reis-core.deleteTrip',
    feature: 'reis',
    fallbackErrorMessage: 'Interne serverfout',
    audit: { action: 'reis.trip.deleted' },
    handler: async (id, ctx) => {
        const existing = await fetchTripByIdDb(id);
        await deleteTripDb(id);

        ctx.setAudit({
            resource: {
                type: 'trip',
                id: String(id),
                label: existing?.name ?? `Reis #${id}`,
            },
            before: existing
                ? {
                    name: existing.name,
                    start_date: existing.start_date,
                    end_date: existing.end_date,
                    registration_open: existing.registration_open,
                }
                : undefined,
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/instellingen');
        revalidatePath('/beheer/reis/activiteiten');
        return { success: true };
    },
});

export async function deleteTrip(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteTrip(id);
}

const executeToggleReisVisibility = withBeheerAction<
    void,
    void,
    { success: boolean; show?: boolean; error?: string }
>({
    actionName: 'beheer-reis-core.toggleReisVisibility',
    feature: 'reis',
    requireLeader: true,
    leaderErrorMessage: 'Alleen de reisleiding, bestuur of ICT mogen de zichtbaarheid van de reismodule wijzigen.',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'reis.trip.visibility_toggled' },
    handler: async (_input, ctx) => {
        if (isAccEnvironment()) {
            return { success: false, error: 'Op de acceptatie-omgeving staan alle modules altijd aan.' };
        }

        const rows = await db
            .select({
                id: schema.feature_flags.id,
                is_active: schema.feature_flags.is_active,
            })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.route_match, '/reis'))
            .limit(1);

        const oldStatus = rows.length > 0 ? rows[0].is_active : true;
        const newStatus = !oldStatus;

        if (rows.length > 0) {
            await db
                .update(schema.feature_flags)
                .set({ is_active: newStatus })
                .where(eq(schema.feature_flags.id, rows[0].id));
        } else {
            await db.insert(schema.feature_flags).values({
                name: 'trip_registration',
                route_match: '/reis',
                is_active: newStatus,
            });
        }

        ctx.setAudit({
            resource: {
                type: 'feature_flag',
                id: rows[0]?.id ? String(rows[0].id) : '/reis',
                label: 'Reis module (/reis)',
            },
            before: { is_active: oldStatus },
            after: { is_active: newStatus },
        });

        try {
            const redis = await getRedis();
            await redis.del(FLAGS_CACHE_KEY);
        } catch (error) {
            safeConsoleError('[trip-core.actions.ts][toggleReisVisibility] Redis clear failed:', error);
        }

        revalidateTag('feature_flags', 'max');
        revalidatePath('/', 'layout');
        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/instellingen');

        return { success: true, show: newStatus };
    },
});

export async function toggleReisVisibility(): Promise<{ success: boolean; show?: boolean; error?: string }> {
    return executeToggleReisVisibility(undefined);
}
