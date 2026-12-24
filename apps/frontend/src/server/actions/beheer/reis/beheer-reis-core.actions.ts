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
import {
    createTripInputSchema,
    updateTripInputSchema,
    type Trip,
} from '@salvemundi/validations';
import {
    parseOptionalFormBoolean,
    parseRequiredFormBoolean,
} from '@/lib/reis/trip-beheer.utils';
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
    const parseBool = (key: string, defaultValue = false): boolean | undefined =>
        isUpdate ? parseOptionalFormBoolean(rawData, key) : parseRequiredFormBoolean(rawData, key, defaultValue);

    const hasKey = (key: string): boolean => Object.prototype.hasOwnProperty.call(rawData, key);

    const parseNumberField = (key: string, fallback: number): number | undefined => {
        if (!hasKey(key)) return isUpdate ? undefined : fallback;
        const val = rawData[key];
        if (typeof val !== 'string' || val.trim() === '') return isUpdate ? undefined : fallback;
        const parsed = Number(val);
        return Number.isFinite(parsed) ? parsed : fallback;
    };

    const parseNullableIntField = (key: string): number | null | undefined => {
        if (!hasKey(key)) return isUpdate ? undefined : null;
        const val = rawData[key];
        if (typeof val !== 'string' || val.trim() === '') return null;
        const parsed = Number(val);
        return Number.isFinite(parsed) ? parsed : null;
    };

    const imageValue =
        newImageId ||
        (hasKey(isUpdate ? 'existing_image_id' : 'image')
            ? ((rawData[isUpdate ? 'existing_image_id' : 'image'] as string) || null)
            : isUpdate
              ? undefined
              : null);

    return {
        ...(hasKey('name') || !isUpdate ? { name: rawData.name as string } : {}),
        ...(hasKey('description') || !isUpdate ? { description: (rawData.description as string) || null } : {}),
        registration_open: parseBool('registration_open', false),
        is_bus_trip: parseBool('is_bus_trip', false),
        allow_final_payments: parseBool('allow_final_payments', false),
        allow_deposit_payments: parseBool('allow_deposit_payments', false),
        allow_group_selection: parseBool('allow_group_selection', false),
        show_group_members: parseBool('show_group_members', true),
        max_participants: parseNumberField('max_participants', 0),
        max_crew: parseNullableIntField('max_crew'),
        base_price: parseNumberField('base_price', 0),
        crew_discount: parseNumberField('crew_discount', 0),
        deposit_amount: parseNumberField('deposit_amount', 0),
        ...(hasKey('start_date') || !isUpdate ? { start_date: (rawData.start_date as string) || null } : {}),
        ...(hasKey('end_date') || !isUpdate ? { end_date: (rawData.end_date as string) || null } : {}),
        ...(hasKey('registration_start_date') || !isUpdate
            ? { registration_start_date: amsterdamToUTC(rawData.registration_start_date as string) || null }
            : {}),
        ...(imageValue !== undefined ? { image: imageValue } : {}),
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

        const validated = createTripInputSchema.safeParse(data);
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

        const validated = updateTripInputSchema.safeParse(data);
        if (!validated.success) {
            return {
                success: false,
                error: 'Sommige velden zijn niet correct ingevuld.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                initialData: rawData,
            };
        }

        const { image: rawImageUpdate, ...restValidated } = validated.data;
        const imageIdUpdate: string | null | undefined =
            rawImageUpdate === undefined ? undefined : typeof rawImageUpdate === 'string' ? rawImageUpdate : null;
        const existing = await fetchTripByIdDb(id);
        const success = await updateTripDb(id, {
            ...restValidated,
            ...(imageIdUpdate !== undefined ? { image: imageIdUpdate } : {}),
            base_price: restValidated.base_price !== undefined ? String(restValidated.base_price) : undefined,
            crew_discount: restValidated.crew_discount !== undefined ? String(restValidated.crew_discount) : undefined,
            deposit_amount:
                restValidated.deposit_amount !== undefined ? String(restValidated.deposit_amount) : undefined,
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
