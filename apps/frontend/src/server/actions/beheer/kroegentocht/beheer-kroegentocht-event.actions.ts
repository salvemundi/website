'use server';

import 'server-only';
import { revalidateTag, revalidatePath } from 'next/cache';
import { pubCrawlEventSchema, type PubCrawlEvent } from '@salvemundi/validations/schema/pub-crawl.zod';
import { db, schema } from '@salvemundi/db';
import { eq, and, inArray } from 'drizzle-orm';
import { fetchPubCrawlEventsDb } from '@/server/internal/kroegentocht/kroegentocht-event-db.utils';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';
import { extractGoogleSheetId } from '@/lib/utils/kroegentocht-signups';
import { scheduleKroegSheetSync } from '@/server/internal/kroegentocht/kroegentocht-google-sheet.utils';
import { uploadToDirectus } from '@/server/utils/media';

interface GroupConfig {
    name: string;
    leaders?: unknown[];
}

export async function getPubCrawlEvents(): Promise<PubCrawlEvent[]> {
    await requireBeheerFeature('kroegentocht');
    try {
        return await fetchPubCrawlEventsDb();
    } catch (error) {
        safeConsoleError('[kroegentocht-event.actions.ts][getPubCrawlEvents] Failed to fetch events:', error);
        throw new Error('Kon events niet ophalen');
    }
}

export async function getPubCrawlEvent(id: string | number): Promise<PubCrawlEvent> {
    await requireBeheerFeature('kroegentocht');
    try {
        const { fetchPubCrawlEventByIdDb } = await import(
            '@/server/internal/kroegentocht/kroegentocht-event-db.utils'
        );
        const event = await fetchPubCrawlEventByIdDb(Number(id));
        if (!event) throw new Error('Event niet gevonden');
        return pubCrawlEventSchema.parse(event);
    } catch (error) {
        safeConsoleError(`[kroegentocht-event.actions.ts][getPubCrawlEvent] Failed to fetch event ${id}:`, error);
        throw new Error('Kon event niet ophalen');
    }
}

async function handleGroupCascadeUpdate(
    eventId: number,
    oldGroups: GroupConfig[],
    newGroups: GroupConfig[]
): Promise<void> {
    const oldNames = oldGroups.map((g) => g.name);
    const newNames = newGroups.map((g) => g.name);

    const removedNames = oldNames.filter((name) => !newNames.includes(name));
    const addedNames = newNames.filter((name) => !oldNames.includes(name));

    const renames = new Map<string, string>();

    if (removedNames.length > 0 && addedNames.length > 0) {
        for (let i = 0; i < Math.min(oldGroups.length, newGroups.length); i++) {
            const oldName = oldGroups[i]?.name;
            const newName = newGroups[i]?.name;
            if (
                oldName &&
                newName &&
                oldName !== newName &&
                removedNames.includes(oldName) &&
                addedNames.includes(newName)
            ) {
                renames.set(oldName, newName);
            }
        }
    }

    for (const [oldName, newName] of renames.entries()) {
        await db
            .update(schema.pub_crawl_signups)
            .set({ group_name: newName })
            .where(
                and(
                    eq(schema.pub_crawl_signups.pub_crawl_event_id, eventId),
                    eq(schema.pub_crawl_signups.group_name, oldName)
                )
            );
    }

    const completelyRemoved = removedNames.filter((name) => !renames.has(name));
    if (completelyRemoved.length > 0) {
        await db
            .update(schema.pub_crawl_signups)
            .set({ group_name: null })
            .where(
                and(
                    eq(schema.pub_crawl_signups.pub_crawl_event_id, eventId),
                    inArray(schema.pub_crawl_signups.group_name, completelyRemoved)
                )
            );
    }
}

const executeUpsertPubCrawlEvent = withBeheerAction<
    Partial<PubCrawlEvent>,
    Partial<PubCrawlEvent>,
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-event.upsertPubCrawlEvent',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Opslaan van event mislukt. Controleer de velden of meld het aan de ICT commissie.',
    audit: { action: 'kroegentocht.event.saved' },
    handler: async (data, ctx) => {
        const { id, name, description, date, email, image, whatsapp_community_url } = data;
        const rawSheet = data.google_sheet_id;
        const google_sheet_id = rawSheet === undefined ? undefined : extractGoogleSheetId(rawSheet);
        if (rawSheet && !google_sheet_id) {
            return { success: false, error: 'Ongeldige Google Sheet-link of -ID' };
        }
        const groups = data.groups as unknown;

        let eventId = id ? Number(id) : null;
        let oldGroups: GroupConfig[] = [];

        if (eventId) {
            const oldEvent = await db.query.pub_crawl_events.findFirst({
                columns: { groups: true },
                where: eq(schema.pub_crawl_events.id, eventId),
            });

            if (oldEvent && Array.isArray(oldEvent.groups)) {
                oldGroups = oldEvent.groups.map((g) => {
                    if (g && typeof g === 'object') {
                        const candidate = g as GroupConfig;
                        return {
                            name: typeof candidate.name === 'string' ? candidate.name : '',
                            leaders: Array.isArray(candidate.leaders) ? candidate.leaders : [],
                        };
                    }
                    return { name: '', leaders: [] };
                });
            }

            const updatePayload = {
                ...(name !== undefined && { name }),
                ...(description !== undefined && { description: description || null }),
                ...(date !== undefined && { date: date || null }),
                ...(typeof email === 'string' && { email }),
                ...(image !== undefined && { image: image || null }),
                ...(whatsapp_community_url !== undefined && {
                    whatsapp_community_url: whatsapp_community_url || null,
                }),
                ...(google_sheet_id !== undefined && { google_sheet_id }),
                ...(groups !== undefined && { groups }),
            };

            await db
                .update(schema.pub_crawl_events)
                .set(updatePayload)
                .where(eq(schema.pub_crawl_events.id, eventId));
        } else {
            if (!name || !email) {
                return { success: false, error: 'Naam en e-mail zijn verplicht voor nieuwe evenementen' };
            }
            const insertPayload = {
                name,
                email,
                description: description || null,
                date: date || null,
                image: image || null,
                whatsapp_community_url: whatsapp_community_url || null,
                google_sheet_id: google_sheet_id ?? null,
                groups: groups || [],
            };
            const created = await db
                .insert(schema.pub_crawl_events)
                .values(insertPayload)
                .returning({ id: schema.pub_crawl_events.id });
            if (created.length > 0) eventId = created[0].id;
        }

        if (eventId && groups !== undefined && id && oldGroups.length > 0 && Array.isArray(groups)) {
            await handleGroupCascadeUpdate(eventId, oldGroups, groups as GroupConfig[]);
        }

        ctx.setAudit({
            resource: {
                type: 'pub_crawl_event',
                id: eventId ? String(eventId) : 'new',
                label: name || `Kroegentocht #${eventId ?? 'nieuw'}`,
            },
            after: {
                name: name ?? null,
                date: date ?? null,
                has_image: Boolean(image),
                has_google_sheet: Boolean(google_sheet_id),
                groups_count: Array.isArray(groups) ? groups.length : undefined,
            },
            metadata: { mode: id ? 'update' : 'create' },
        });

        revalidateTag('kroegentocht-events', 'max');
        revalidateTag('kroegentocht-event', 'max');
        revalidatePath('/beheer/kroegentocht');

        return { success: true };
    },
});

export async function upsertPubCrawlEvent(
    data: Partial<PubCrawlEvent>
): Promise<{ success: boolean; error?: string }> {
    return executeUpsertPubCrawlEvent(data);
}

export type UploadPubCrawlImageResult =
    | { success: true; data: { id: string } }
    | { success: false; error: string };

const executeUploadPubCrawlImage = withBeheerAction<FormData, FormData, UploadPubCrawlImageResult>({
    actionName: 'beheer-kroegentocht-event.uploadPubCrawlImage',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Afbeelding uploaden mislukt',
    audit: { action: 'kroegentocht.event.image_uploaded' },
    handler: async (formData, ctx) => {
        const file = formData.get('file') as File | null;
        if (!file) return { success: false, error: 'Geen bestand' };

        const uploadResult = await uploadToDirectus(file);
        if (!uploadResult.success) {
            safeConsoleError('[kroegentocht-event.actions.ts][uploadPubCrawlImage] Failed to upload image:', uploadResult.error);
            return { success: false, error: 'Afbeelding uploaden mislukt' };
        }
        if (!uploadResult.id) {
            return { success: false, error: 'Afbeelding uploaden mislukt' };
        }

        ctx.setAudit({
            resource: { type: 'pub_crawl_image', id: uploadResult.id, label: file.name || uploadResult.id },
            after: {
                asset_id: uploadResult.id,
                file_name: file.name,
                file_size: file.size,
            },
        });

        return { success: true, data: { id: uploadResult.id } };
    },
});

export async function uploadPubCrawlImage(formData: FormData): Promise<UploadPubCrawlImageResult> {
    return executeUploadPubCrawlImage(formData);
}

const executeUpdatePubCrawlEventGroups = withBeheerAction<
    { eventId: number; groups: unknown[] },
    { eventId: number; groups: unknown[] },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-event.updatePubCrawlEventGroups',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Bijwerken groepsindeling mislukt',
    audit: { action: 'kroegentocht.event.groups_updated' },
    handler: async ({ eventId, groups }, ctx) => {
        await db
            .update(schema.pub_crawl_events)
            .set({ groups })
            .where(eq(schema.pub_crawl_events.id, eventId));
        scheduleKroegSheetSync(eventId);

        ctx.setAudit({
            resource: { type: 'pub_crawl_event', id: String(eventId), label: `Kroegentocht #${eventId}` },
            after: { groups_count: groups.length },
        });

        revalidateTag('kroegentocht-events', 'max');
        revalidateTag('kroegentocht-event', 'max');
        revalidatePath('/beheer/kroegentocht');
        return { success: true };
    },
});

export async function updatePubCrawlEventGroups(
    eventId: number,
    groups: unknown[]
): Promise<{ success: boolean; error?: string }> {
    return executeUpdatePubCrawlEventGroups({ eventId, groups });
}
