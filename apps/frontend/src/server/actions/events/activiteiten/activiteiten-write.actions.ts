'use server';

import { z } from 'zod';
import { revalidateTag, revalidatePath } from "next/cache";
import { db, schema } from "@salvemundi/db";
import { eq, sql, and, ne } from "drizzle-orm";
import { activityAdminSchema } from "@salvemundi/validations";
import { logFrontendAdminAction } from '@/server/utils/audit-logger';
import { safeConsoleError } from '@/server/utils/logger';
import { uploadToDirectus } from '@/server/utils/media';
import { deleteEventDb } from "@/server/internal/activiteiten/activiteiten-db.utils";
import { enforceFeatureAccess } from "@/server/actions/beheer/beheer-utils.actions";
import { canAccess } from "@/shared/lib/permissions";
import { amsterdamToUTC } from '@/lib/utils/date-utils';

async function uploadActivityImage(imageFile: File | null): Promise<{ success: true; imageId: string | null } | { success: false; error: string }> {
    const uploadResult = await uploadToDirectus(imageFile);
    if (!uploadResult.success) {
        return { success: false, error: uploadResult.error };
    }
    return { success: true, imageId: uploadResult.id };
}

export async function verifyActivityBOLA(eventId: number) {
    const { user } = await enforceFeatureAccess('activiteiten');

    if (canAccess(user.committees, 'commissies')) return user;

    const rows = await db.select({ committee_id: schema.events.committee_id })
        .from(schema.events)
        .where(eq(schema.events.id, eventId))
        .limit(1);
        
    const activityCommitteeId = rows[0]?.committee_id;
    const userCommitteeIds = user.committees.map(c => Number(c.id));

    if (!userCommitteeIds.includes(Number(activityCommitteeId))) {
        throw new Error("Helaas, je mag alleen activiteiten van je eigen commissie beheren.");
    }

    return user;
}

export async function deleteActivity(eventId: number) {
    try {
        await verifyActivityBOLA(eventId);
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "Geen toegang" };
    }

    try {
        const existingRows = await db.select({
            name: schema.events.name,
            event_date: schema.events.event_date,
            location: schema.events.location,
            status: schema.events.status,
            committee_id: schema.events.committee_id,
        }).from(schema.events).where(eq(schema.events.id, eventId)).limit(1);
        const existing = existingRows.at(0);

        const success = await deleteEventDb(eventId);
        if (!success) throw new Error("Deletion from database failed");

        await logFrontendAdminAction({
            action: 'activiteiten.activity.deleted',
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
    } catch {
        return { success: false, error: "Verwijderen mislukt" };
    }
}

export type CreateActivityResult =
    | { success: true; id: number }
    | { success: false; error: string; fieldErrors?: Record<string, string[]>; initialData?: { [key: string]: unknown } };

export async function createActivityAction(prevState: unknown, formData: FormData): Promise<CreateActivityResult> {
    const { isLeader } = await enforceFeatureAccess('activiteiten');
    if (!isLeader) {
        throw new Error("Helaas, alleen commissieleiders en het beheer mogen activiteiten aanpassen.");
    }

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

    const validated = activityAdminSchema.safeParse(rawData);
    if (!validated.success) {
        return {
            error: "Sommige velden zijn niet correct ingevuld. Controleer het formulier.",
            fieldErrors: z.flattenError(validated.error).fieldErrors,
            success: false,
            initialData: rawData
        };
    }

    const data = validated.data;

    const nameCheck = await db.query.events.findFirst({
        columns: { id: true },
        where: eq(sql`LOWER(${schema.events.name})`, data.name.toLowerCase())
    });
    if (nameCheck) {
        return {
            success: false,
            error: `Er bestaat al een activiteit met de naam "${data.name}". Kies een unieke naam.`,
            initialData: rawData
        };
    }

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
        status: data.status === 'scheduled' ? 'published' : data.status,
        publish_date: data.publish_date ? amsterdamToUTC(data.publish_date) : null,
        ...(imageId && { image: imageId }),
    };

    try {
        const createdItems = await db.insert(schema.events).values(insertPayload).returning();
        const newItem = createdItems[0];

        await logFrontendAdminAction({
            action: 'activiteiten.activity.created',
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
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[activities-write.actions.ts][createActivityAction] ', `Drizzle createItem failed: ${typedError.message}`);
        await logFrontendAdminAction({
            action: 'activiteiten.activity.create_failed',
            resource: {
                type: 'event',
                id: null,
                label: data.name,
            },
            error: typedError,
            errorMessage: typedError.message,
            metadata: { payload: insertPayload },
        });
        return { success: false, error: 'Activiteit is niet aangemaakt.', initialData: rawData };
    }
}

export async function updateActivityAction(eventId: number, prevState: unknown, formData: FormData) {
    try {
        await verifyActivityBOLA(eventId);
    } catch (error: unknown) {
        return { success: false, error: error instanceof Error ? error.message : "Geen toegang" };
    }

    try {
        const existing = await db.query.events.findFirst({
            where: eq(schema.events.id, eventId)
        });

        if (!existing) return { error: "Activiteit niet gevonden", success: false };
        const oldData = existing as unknown as { [key: string]: unknown };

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

        const validated = activityAdminSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                error: "Sommige velden zijn niet correct ingevuld. Controleer het formulier.",
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                success: false,
                initialData: rawData
            };
        }

        const data = validated.data;

        const oldName = oldData.name as string | undefined;
        if (data.name.toLowerCase() !== oldName?.toLowerCase()) {
            const nameCheck = await db.query.events.findFirst({
                columns: { id: true },
                where: and(
                    eq(sql`LOWER(${schema.events.name})`, data.name.toLowerCase()),
                    ne(schema.events.id, eventId)
                )
            });
            if (nameCheck) {
                return {
                    success: false,
                    error: `Er bestaat al een andere activiteit met de naam "${data.name}".`
                };
            }
        }

        const updatePayload = {
            name: data.name,
            event_date: data.event_date,
            description: data.description || null,
            description_logged_in: data.description_logged_in || null,
            price_members: data.price_members.toString(),
            price_non_members: data.price_non_members.toString(),
            max_sign_ups: data.max_sign_ups || null,
            only_members: data.only_members,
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

        try {
            await db.update(schema.events).set(updatePayload).where(eq(schema.events.id, eventId));

            await logFrontendAdminAction({
                action: 'activiteiten.activity.updated',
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
        } catch (error) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[activities-write.actions.ts][updateActivityAction] ', `Drizzle updateItem failed: ${typedError.message}`);
            await logFrontendAdminAction({
                action: 'activiteiten.activity.update_failed',
                resource: {
                    type: 'event',
                    id: String(eventId),
                    label: existing.name,
                },
                error: typedError,
                errorMessage: typedError.message,
            });
            return { success: false, error: 'Wijzigingen zijn niet opgeslagen.' };
        }
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Interne serverfout';
        safeConsoleError('[activities-write.actions.ts][updateActivityAction] ', `Outer catch error: ${msg}`);
        return { error: msg, success: false };
    }
}