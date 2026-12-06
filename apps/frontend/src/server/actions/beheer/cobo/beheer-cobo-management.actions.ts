'use server';

import { db, schema } from '@salvemundi/db';
import { eq, and, sql, inArray, type SQL } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import {
    createCoboGuestBoardFormSchema,
    updateCoboBoardPreferenceFormSchema,
} from '@salvemundi/validations';
import { withBeheerAction } from '@/server/actions/action-wrapper';

type CoboEventRow = typeof schema.cobo.$inferSelect;
type CoboGuestBoardRow = typeof schema.cobo_guest_boards.$inferSelect;

type CreateCoboEventResult = { success: true; event: CoboEventRow } | { success: false; error: string };
type SimpleCoboResult = { success: true } | { success: false; error: string };
type AddGuestBoardResult = { success: true; guestBoard: CoboGuestBoardRow } | { success: false; error: string };

const executeCreateCoboEvent = withBeheerAction<
    { title: string; date?: string; location?: string; description?: string },
    { title: string; date?: string; location?: string; description?: string },
    CreateCoboEventResult
>({
    actionName: 'beheer-cobo-management.createCoboEventAction',
    feature: 'cobo',
    fallbackErrorMessage: 'Kon nieuw CoBo evenement niet aanmaken.',
    audit: { action: 'cobo.event.created' },
    handler: async (data, ctx) => {
        const now = new Date().toISOString();
        const dateValue = data.date ? new Date(data.date).toISOString() : null;
        const locationValue = data.location || 'Borrelbar Eindhoven';
        const descriptionValue = data.description || null;

        const [newEvent] = await db
            .insert(schema.cobo)
            .values({
                title: data.title,
                date: dateValue,
                location: locationValue,
                description: descriptionValue,
                date_created: now,
                date_updated: now,
            })
            .returning();

        ctx.setAudit({
            resource: { type: 'cobo_event', id: String(newEvent.id), label: newEvent.title },
            after: {
                title: newEvent.title,
                date: dateValue,
                location: locationValue,
                description: descriptionValue,
            },
        });

        revalidatePath('/cobo');
        revalidatePath('/beheer/cobo');

        return { success: true as const, event: newEvent };
    },
});

export async function createCoboEventAction(data: {
    title: string;
    date?: string;
    location?: string;
    description?: string;
}): Promise<CreateCoboEventResult> {
    return executeCreateCoboEvent(data);
}

const executeUpdateCoboEvent = withBeheerAction<
    { id: number; data: { title?: string; date?: string; location?: string; description?: string } },
    { id: number; data: { title?: string; date?: string; location?: string; description?: string } },
    SimpleCoboResult
>({
    actionName: 'beheer-cobo-management.updateCoboEventAction',
    feature: 'cobo',
    fallbackErrorMessage: 'Bijwerken van CoBo is mislukt.',
    audit: { action: 'cobo.event.updated' },
    handler: async ({ id, data }, ctx) => {
        const existing = await db.query.cobo.findFirst({
            where: eq(schema.cobo.id, id),
            columns: { title: true, date: true, location: true, description: true },
        });

        const now = new Date().toISOString();
        const nextDate = data.date !== undefined ? (data.date ? new Date(data.date).toISOString() : null) : undefined;
        const updates = {
            ...(data.title !== undefined && { title: data.title }),
            ...(nextDate !== undefined && { date: nextDate }),
            ...(data.location !== undefined && { location: data.location }),
            ...(data.description !== undefined && { description: data.description }),
        };

        await db
            .update(schema.cobo)
            .set({
                ...updates,
                date_updated: now,
            })
            .where(eq(schema.cobo.id, id));

        ctx.setAudit({
            resource: { type: 'cobo_event', id: String(id), label: data.title ?? existing?.title ?? `CoBo #${id}` },
            before: existing
                ? {
                    title: existing.title,
                    date: existing.date,
                    location: existing.location,
                    description: existing.description,
                }
                : undefined,
            after: updates,
        });

        revalidatePath('/cobo');
        revalidatePath('/beheer/cobo');

        return { success: true as const };
    },
});

export async function updateCoboEventAction(
    id: number,
    data: {
        title?: string;
        date?: string;
        location?: string;
        description?: string;
    }
): Promise<SimpleCoboResult> {
    return executeUpdateCoboEvent({ id, data });
}

const executeUpdateBoardPreference = withBeheerAction({
    actionName: 'beheer-cobo-management.updateBoardPreferenceAction',
    feature: 'cobo',
    schema: updateCoboBoardPreferenceFormSchema,
    validationErrorMessage: 'Opslaan van bestuurslid voorkeuren mislukt.',
    fallbackErrorMessage: 'Opslaan van bestuurslid voorkeuren mislukt.',
    audit: { action: 'cobo.preference.updated' },
    handler: async (parsed, ctx): Promise<SimpleCoboResult> => {
        if (!parsed.cobo_id || !parsed.user_id) {
            return { success: false as const, error: 'Ongeldige cobo of gebruiker ID.' };
        }
        const now = new Date().toISOString();

        const existing = await db.query.cobo_board_preferences.findFirst({
            where: and(
                eq(schema.cobo_board_preferences.cobo_id, parsed.cobo_id),
                eq(schema.cobo_board_preferences.user_id, parsed.user_id)
            ),
        });

        const nextValues = {
            drinks_alcohol: parsed.drinks_alcohol,
            vetoes: parsed.vetoes || null,
            dietary_requirements: parsed.dietary_requirements || null,
            notes: parsed.notes || null,
        };

        if (existing) {
            await db
                .update(schema.cobo_board_preferences)
                .set({
                    ...nextValues,
                    date_updated: now,
                })
                .where(eq(schema.cobo_board_preferences.id, existing.id));
        } else {
            await db.insert(schema.cobo_board_preferences).values({
                cobo_id: parsed.cobo_id,
                user_id: parsed.user_id,
                ...nextValues,
                date_created: now,
                date_updated: now,
            });
        }

        ctx.setAudit({
            resource: {
                type: 'cobo_board_preference',
                id: `${parsed.cobo_id}:${parsed.user_id}`,
                label: `Voorkeur CoBo #${parsed.cobo_id}`,
            },
            before: existing
                ? {
                    drinks_alcohol: existing.drinks_alcohol,
                    vetoes: existing.vetoes,
                    dietary_requirements: existing.dietary_requirements,
                    notes: existing.notes,
                }
                : undefined,
            after: nextValues,
            metadata: { cobo_id: parsed.cobo_id, user_id: parsed.user_id },
        });

        revalidatePath('/cobo');
        revalidatePath('/beheer/cobo');

        return { success: true as const };
    },
});

export async function updateBoardPreferenceAction(input: {
    cobo_id: number;
    user_id: string;
    drinks_alcohol: boolean;
    vetoes?: string;
    dietary_requirements?: string;
    notes?: string;
}): Promise<SimpleCoboResult> {
    return executeUpdateBoardPreference(input);
}

const executeAddGuestBoard = withBeheerAction({
    actionName: 'beheer-cobo-management.addGuestBoardAction',
    feature: 'cobo',
    schema: createCoboGuestBoardFormSchema,
    validationErrorMessage: 'Toevoegen van gasten is mislukt.',
    fallbackErrorMessage: 'Toevoegen van gasten is mislukt.',
    audit: { action: 'cobo.guest_board.added' },
    handler: async (parsed, ctx): Promise<AddGuestBoardResult> => {
        if (!parsed.cobo_id) {
            return { success: false as const, error: 'Ongeldig CoBo ID.' };
        }
        const now = new Date().toISOString();

        const lastBoard = await db.query.cobo_guest_boards.findFirst({
            where: eq(schema.cobo_guest_boards.cobo_id, parsed.cobo_id),
            orderBy: [sql`${schema.cobo_guest_boards.position} DESC`],
        });

        const nextPosition = (lastBoard?.position ?? 0) + 1;

        const [created] = await db
            .insert(schema.cobo_guest_boards)
            .values({
                cobo_id: parsed.cobo_id,
                board_name: parsed.board_name,
                activity_type: parsed.activity_type,
                activity_custom: parsed.activity_custom || null,
                position: nextPosition,
                status: 'waiting',
                date_created: now,
                date_updated: now,
            })
            .returning();

        ctx.setAudit({
            resource: { type: 'cobo_guest_board', id: String(created.id), label: created.board_name },
            after: {
                cobo_id: parsed.cobo_id,
                board_name: created.board_name,
                activity_type: created.activity_type,
                activity_custom: created.activity_custom,
                position: nextPosition,
                status: 'waiting',
            },
        });

        return { success: true as const, guestBoard: created };
    },
});

export async function addGuestBoardAction(input: {
    cobo_id: number;
    board_name: string;
    activity_type: string;
    activity_custom?: string;
}): Promise<AddGuestBoardResult> {
    return executeAddGuestBoard(input);
}

const executeUpdateGuestBoardStatus = withBeheerAction<
    { id: number; status: string },
    { id: number; status: string },
    SimpleCoboResult
>({
    actionName: 'beheer-cobo-management.updateGuestBoardStatusAction',
    feature: 'cobo',
    fallbackErrorMessage: 'Status bijwerken mislukt.',
    audit: { action: 'cobo.guest_board.status_updated' },
    handler: async ({ id, status }, ctx) => {
        const existing = await db.query.cobo_guest_boards.findFirst({
            where: eq(schema.cobo_guest_boards.id, id),
            columns: { board_name: true, status: true },
        });

        const now = new Date().toISOString();
        await db
            .update(schema.cobo_guest_boards)
            .set({
                status,
                date_updated: now,
            })
            .where(eq(schema.cobo_guest_boards.id, id));

        ctx.setAudit({
            resource: {
                type: 'cobo_guest_board',
                id: String(id),
                label: existing?.board_name ?? `Gastbestuur #${id}`,
            },
            before: existing ? { status: existing.status } : undefined,
            after: { status },
        });

        return { success: true as const };
    },
});

export async function updateGuestBoardStatusAction(id: number, status: string): Promise<SimpleCoboResult> {
    return executeUpdateGuestBoardStatus({ id, status });
}

const executeReorderGuestBoards = withBeheerAction<
    { coboId: number; orderedIds: number[] },
    { coboId: number; orderedIds: number[] },
    SimpleCoboResult
>({
    actionName: 'beheer-cobo-management.reorderGuestBoardsAction',
    feature: 'cobo',
    fallbackErrorMessage: 'Volgorde opslaan is mislukt.',
    audit: { action: 'cobo.guest_board.reordered' },
    handler: async ({ coboId, orderedIds }, ctx) => {
        ctx.setAudit({
            resource: { type: 'cobo_event', id: String(coboId), label: `CoBo #${coboId}` },
            after: { ordered_ids: orderedIds },
            metadata: { count: orderedIds.length },
        });

        if (orderedIds.length === 0) {
            return { success: true as const };
        }

        const now = new Date().toISOString();
        const sqlChunks: SQL[] = [sql`CASE `];
        for (let i = 0; i < orderedIds.length; i++) {
            sqlChunks.push(sql`WHEN ${schema.cobo_guest_boards.id} = ${orderedIds[i]} THEN ${i + 1} `);
        }
        sqlChunks.push(sql`ELSE ${schema.cobo_guest_boards.position} END`);
        const finalCaseSql = sql.join(sqlChunks, sql.raw(''));

        await db
            .update(schema.cobo_guest_boards)
            .set({
                position: finalCaseSql,
                date_updated: now,
            })
            .where(
                and(
                    eq(schema.cobo_guest_boards.cobo_id, coboId),
                    inArray(schema.cobo_guest_boards.id, orderedIds)
                )
            );

        return { success: true as const };
    },
});

export async function reorderGuestBoardsAction(coboId: number, orderedIds: number[]): Promise<SimpleCoboResult> {
    return executeReorderGuestBoards({ coboId, orderedIds });
}

const executeDeleteGuestBoard = withBeheerAction<number, number, SimpleCoboResult>({
    actionName: 'beheer-cobo-management.deleteGuestBoardAction',
    feature: 'cobo',
    fallbackErrorMessage: 'Verwijderen mislukt.',
    audit: { action: 'cobo.guest_board.deleted' },
    handler: async (id, ctx) => {
        const existing = await db.query.cobo_guest_boards.findFirst({
            where: eq(schema.cobo_guest_boards.id, id),
            columns: { board_name: true, cobo_id: true, activity_type: true, status: true },
        });

        await db.delete(schema.cobo_guest_boards).where(eq(schema.cobo_guest_boards.id, id));

        ctx.setAudit({
            resource: {
                type: 'cobo_guest_board',
                id: String(id),
                label: existing?.board_name ?? `Gastbestuur #${id}`,
            },
            before: existing
                ? {
                    cobo_id: existing.cobo_id,
                    board_name: existing.board_name,
                    activity_type: existing.activity_type,
                    status: existing.status,
                }
                : undefined,
        });

        return { success: true as const };
    },
});

export async function deleteGuestBoardAction(id: number): Promise<SimpleCoboResult> {
    return executeDeleteGuestBoard(id);
}
