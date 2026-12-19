'use server';

import { z } from 'zod';
import { revalidateTag, revalidatePath } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq, sql, and, ne } from 'drizzle-orm';
import { activityBeheerSchema } from '@salvemundi/validations';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { uploadToDirectus } from '@/server/utils/media';
import { deleteEventDb } from '@/server/internal/activiteiten/activiteiten-db.utils';
import { requireBeheerFeature, type BeheerUser } from '@/server/auth/auth-utils';
import {
    hasActivityCommitteeAccess,
    type ActivityCommitteeCheckOptions,
} from '@/server/internal/activiteiten/activity-bola.utils';
import { amsterdamToUTC } from '@/lib/utils/date-utils';

async function uploadActivityImage(
    imageFile: File | null
): Promise<{ success: true; imageId: string | null } | { success: false; error: string }> {
    const uploadResult = await uploadToDirectus(imageFile);
    if (!uploadResult.success) {
        return { success: false, error: uploadResult.error };
    }
    return { success: true, imageId: uploadResult.id };
}

export async function verifyActivityBOLA(
    eventId: number,
    options?: ActivityCommitteeCheckOptions
): Promise<BeheerUser> {
    const { user } = await requireBeheerFeature('activiteiten');

    const rows = await db
        .select({ committee_id: schema.events.committee_id })
        .from(schema.events)
        .where(eq(schema.events.id, eventId))
        .limit(1);

    const activityCommitteeId = rows[0]?.committee_id;

    if (!hasActivityCommitteeAccess(user.committees, activityCommitteeId, options)) {
        throw new Error(
            options?.requireLeader
                ? 'Helaas, alleen commissieleiders van de eigen commissie en het beheer mogen deze activiteit aanpassen.'
                : 'Helaas, je mag alleen activiteiten van je eigen commissie beheren.'
        );
    }

    return user;
}

const executeDeleteActivity = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'activiteiten-write.deleteActivity',
    feature: 'activiteiten',
    requireLeader: true,
    leaderErrorMessage: 'Helaas, alleen commissieleiders en het beheer mogen activiteiten verwijderen.',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'activiteiten.activity.deleted' },
    handler: async (eventId, ctx) => {
        try {
            await verifyActivityBOLA(eventId, { requireLeader: true });
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Geen toegang' };
        }

        const existingRows = await db
            .select({
                name: schema.events.name,
                event_date: schema.events.event_date,
                location: schema.events.location,
                status: schema.events.status,
                committee_id: schema.events.committee_id,
            })
            .from(schema.events)
            .where(eq(schema.events.id, eventId))
            .limit(1);
        const existing = existingRows.at(0);

        const success = await deleteEventDb(eventId);
        if (!success) throw new Error('Deletion from database failed');

        ctx.setAudit({
            resource: {
                type: 'event',
                id: String(eventId),
                label: existing?.name ?? `Activiteit #${eventId}`,
            },
            before: existing
                ? {
                    name: existing.name,
                    event_date: existing.event_date,
                    location: existing.location,
                    status: existing.status,
                    committee_id: existing.committee_id,
                }
                : undefined,
        });

        revalidateTag('events', 'max');
        revalidatePath('/beheer/activiteiten');
        revalidatePath('/beheer');
        return { success: true };
    },
});

export async function deleteActivity(eventId: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteActivity(eventId);
}

export type CreateActivityResult =
    | { success: true; id: number }
    | { success: false; error: string; fieldErrors?: ActionFieldErrors; initialData?: { [key: string]: unknown } };

export type UpdateActivityResult =
    | { success: true }
    | { success: false; error: string; fieldErrors?: ActionFieldErrors; initialData?: { [key: string]: unknown } };

const executeCreateActivity = withBeheerAction<FormData, FormData, CreateActivityResult>({
    actionName: 'activiteiten-write.createActivityAction',
    feature: 'activiteiten',
    requireLeader: true,
    leaderErrorMessage: 'Helaas, alleen commissieleiders en het beheer mogen activiteiten aanpassen.',
    fallbackErrorMessage: 'Activiteit is niet aangemaakt.',
    audit: {
        action: 'activiteiten.activity.created',
        failureAction: 'activiteiten.activity.create_failed',
    },
    handler: async (formData, ctx) => {
        const imageFile = formData.get('imageFile') as File | null;
        const uploadResult = await uploadActivityImage(imageFile);
        if (!uploadResult.success) {
            return { success: false, error: uploadResult.error };
        }

        const imageId = uploadResult.imageId;

        const rawData: { [key: string]: unknown } = {};
        formData.forEach((value, key) => {
            if (key !== 'imageFile') rawData[key] = value;
        });

        const validated = activityBeheerSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                error: 'Sommige velden zijn niet correct ingevuld. Controleer het formulier.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                success: false,
                initialData: rawData,
            };
        }

        const data = validated.data;
        if (!hasActivityCommitteeAccess(ctx.user.committees, data.committee_id, { requireLeader: true })) {
            return {
                success: false,
                error: 'Helaas, je mag alleen activiteiten aanmaken voor je eigen commissie.',
                initialData: rawData,
            };
        }
        ctx.setAudit({ resource: { type: 'event', id: null, label: data.name } });

        const nameCheck = await db.query.events.findFirst({
            columns: { id: true },
            where: eq(sql`LOWER(${schema.events.name})`, data.name.toLowerCase()),
        });
        if (nameCheck) {
            return {
                success: false,
                error: `Er bestaat al een activiteit met de naam "${data.name}". Kies een unieke naam.`,
                initialData: rawData,
            };
        }

        const thresholdValue = data.signup_counter_threshold_value;
        const thresholdType = thresholdValue !== null ? (data.signup_counter_threshold_type ?? 'count') : null;

        const insertPayload = {
            name: data.name,
            description: data.description,
            short_description: data.short_description || null,
            description_logged_in: data.description_logged_in || null,
            event_date: data.event_date,
            event_time: data.event_time || null,
            event_date_end: data.event_date_end || null,
            event_time_end: data.event_time_end || null,
            location: data.location || null,
            max_sign_ups: data.max_sign_ups || null,
            price_members: data.price_members.toString(),
            price_non_members: data.price_non_members.toString(),
            registration_deadline: data.registration_deadline ? amsterdamToUTC(data.registration_deadline) : null,
            custom_url: data.custom_url || null,
            committee_id: data.committee_id || null,
            contact: data.contact || null,
            only_members: data.only_members,
            show_signup_counter: data.show_signup_counter,
            signup_counter_threshold_type: thresholdType,
            signup_counter_threshold_value: thresholdValue,
            status: data.status === 'scheduled' ? 'published' : data.status,
            publish_date: data.publish_date ? amsterdamToUTC(data.publish_date) : null,
            ...(imageId && { image: imageId }),
        };

        const createdItems = await db.insert(schema.events).values(insertPayload).returning();
        const newItem = createdItems[0];

        ctx.setAudit({
            resource: {
                type: 'event',
                id: String(newItem.id),
                label: data.name,
            },
            after: insertPayload,
        });

        revalidateTag('events', 'max');
        revalidatePath('/beheer/activiteiten');
        revalidatePath(`/beheer/activiteiten/${newItem.id}/bewerken`);
        revalidatePath('/beheer');

        return { success: true, id: newItem.id };
    },
});

export async function createActivityAction(_prevState: unknown, formData: FormData): Promise<CreateActivityResult> {
    return executeCreateActivity(formData);
}

const executeUpdateActivity = withBeheerAction<
    { eventId: number; formData: FormData },
    { eventId: number; formData: FormData },
    UpdateActivityResult
>({
    actionName: 'activiteiten-write.updateActivityAction',
    feature: 'activiteiten',
    requireLeader: true,
    leaderErrorMessage: 'Helaas, alleen commissieleiders en het beheer mogen activiteiten aanpassen.',
    fallbackErrorMessage: 'Wijzigingen zijn niet opgeslagen.',
    audit: {
        action: 'activiteiten.activity.updated',
        failureAction: 'activiteiten.activity.update_failed',
    },
    handler: async ({ eventId, formData }, ctx) => {
        try {
            await verifyActivityBOLA(eventId, { requireLeader: true });
        } catch (error: unknown) {
            return { success: false, error: error instanceof Error ? error.message : 'Geen toegang' };
        }

        const existing = await db.query.events.findFirst({
            where: eq(schema.events.id, eventId),
        });

        if (!existing) return { error: 'Activiteit niet gevonden', success: false };
        ctx.setAudit({ resource: { type: 'event', id: String(eventId), label: existing.name } });

        const imageFile = formData.get('imageFile') as File | null;
        let imageId: string | null | undefined = undefined;
        const removeImage = formData.get('removeImage') === 'true';

        if (imageFile && imageFile.size > 0 && imageFile.name !== 'undefined') {
            const uploadResult = await uploadActivityImage(imageFile);
            if (!uploadResult.success) {
                return { success: false, error: uploadResult.error };
            }
            imageId = uploadResult.imageId;
        } else if (removeImage) {
            imageId = null;
        }

        const rawData: { [key: string]: unknown } = {};
        formData.forEach((value, key) => {
            if (key !== 'imageFile' && key !== 'removeImage') rawData[key] = value;
        });

        const validated = activityBeheerSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                error: 'Sommige velden zijn niet correct ingevuld. Controleer het formulier.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                success: false,
                initialData: rawData,
            };
        }

        const data = validated.data;
        if (!hasActivityCommitteeAccess(ctx.user.committees, data.committee_id, { requireLeader: true })) {
            return {
                success: false,
                error: 'Helaas, je mag een activiteit alleen koppelen aan je eigen commissie.',
            };
        }

        if (data.name.toLowerCase() !== existing.name.toLowerCase()) {
            const nameCheck = await db.query.events.findFirst({
                columns: { id: true },
                where: and(
                    eq(sql`LOWER(${schema.events.name})`, data.name.toLowerCase()),
                    ne(schema.events.id, eventId)
                ),
            });
            if (nameCheck) {
                return {
                    success: false,
                    error: `Er bestaat al een andere activiteit met de naam "${data.name}".`,
                };
            }
        }

        const thresholdValue = data.signup_counter_threshold_value;
        const thresholdType = thresholdValue !== null ? (data.signup_counter_threshold_type ?? 'count') : null;

        const updatePayload = {
            name: data.name,
            event_date: data.event_date,
            description: data.description || null,
            description_logged_in: data.description_logged_in || null,
            price_members: data.price_members.toString(),
            price_non_members: data.price_non_members.toString(),
            max_sign_ups: data.max_sign_ups || null,
            only_members: data.only_members,
            show_signup_counter: data.show_signup_counter,
            signup_counter_threshold_type: thresholdType,
            signup_counter_threshold_value: thresholdValue,
            committee_id: data.committee_id || null,
            contact: data.contact || null,
            event_time: data.event_time || null,
            location: data.location || null,
            event_time_end: data.event_time_end || null,
            registration_deadline: data.registration_deadline ? amsterdamToUTC(data.registration_deadline) : null,
            publish_date: data.publish_date ? amsterdamToUTC(data.publish_date) : null,
            event_date_end: data.event_date_end || null,
            custom_url: data.custom_url || null,
            short_description: data.short_description || null,
            status: data.status === 'scheduled' ? 'published' : data.status,
            ...(imageId !== undefined && { image: imageId }),
        };

        await db.update(schema.events).set(updatePayload).where(eq(schema.events.id, eventId));

        ctx.setAudit({
            resource: {
                type: 'event',
                id: String(eventId),
                label: data.name,
            },
            before: {
                name: existing.name,
                event_date: existing.event_date,
                description: existing.description,
                description_logged_in: existing.description_logged_in,
                price_members: String(existing.price_members),
                price_non_members: String(existing.price_non_members),
                max_sign_ups: existing.max_sign_ups,
                only_members: existing.only_members,
                show_signup_counter: existing.show_signup_counter,
                signup_counter_threshold_type: existing.signup_counter_threshold_type,
                signup_counter_threshold_value: existing.signup_counter_threshold_value,
                committee_id: existing.committee_id,
                contact: existing.contact,
                event_time: existing.event_time,
                location: existing.location,
                event_time_end: existing.event_time_end,
                registration_deadline: existing.registration_deadline,
                publish_date: existing.publish_date,
                event_date_end: existing.event_date_end,
                custom_url: existing.custom_url,
                short_description: existing.short_description,
                status: existing.status,
                ...(imageId !== undefined && { image: existing.image }),
            },
            after: updatePayload,
        });

        revalidateTag('events', 'max');
        revalidateTag(`event_${eventId}`, 'max');
        revalidatePath('/beheer/activiteiten');
        revalidatePath(`/beheer/activiteiten/${eventId}/bewerken`);
        revalidatePath('/beheer');

        return { success: true };
    },
});

export async function updateActivityAction(
    eventId: number,
    _prevState: unknown,
    formData: FormData
): Promise<UpdateActivityResult> {
    return executeUpdateActivity({ eventId, formData });
}
