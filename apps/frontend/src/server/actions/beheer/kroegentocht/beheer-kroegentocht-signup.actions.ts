'use server';

import 'server-only';
import { revalidateTag, unstable_noStore as noStore } from 'next/cache';
import { type PubCrawlSignup } from '@salvemundi/validations/schema/pub-crawl.zod';
import { db, schema } from '@salvemundi/db';
import { paidPubCrawlSignupWhere } from '@salvemundi/db/payment-visibility';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
    fetchPubCrawlSignupsDb,
    fetchPubCrawlSignupByIdDb,
    updatePubCrawlSignupDb,
    deletePubCrawlSignupDb,
} from '@/server/internal/kroegentocht/kroegentocht-signup-db.utils';
import { canTogglePaidCheckIn } from '@/server/internal/activiteiten/activiteiten-checkin';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFailureResult } from '@/server/actions/action-wrapper';
import { canExportFeature } from '@/shared/lib/permissions';
import { serializeCsvRows, type CsvExportResult } from '@/shared/lib/utils/csv';
import { safeConsoleError } from '@/server/utils/logger';
import {
    scheduleKroegSheetSync,
    syncKroegSheetNow,
    getKroegSheetUrl,
    getKroegGroupRowsForCsv,
} from '@/server/internal/kroegentocht/kroegentocht-google-sheet.utils';

export async function getPubCrawlSignups(
    eventId: number
): Promise<Awaited<ReturnType<typeof fetchPubCrawlSignupsDb>>> {
    noStore();
    await requireBeheerFeature('kroegentocht');
    try {
        const sqlSignups = await fetchPubCrawlSignupsDb(eventId);
        scheduleKroegSheetSync(eventId);
        return sqlSignups;
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError(
            '[kroegentocht-signup.actions.ts][getPubCrawlSignups] ',
            `Failed to fetch signups: ${typedError.message}`
        );
        throw new Error('Kon aanmeldingen niet ophalen');
    }
}

export async function getPubCrawlSignup(
    id: number
): Promise<Awaited<ReturnType<typeof fetchPubCrawlSignupByIdDb>>> {
    await requireBeheerFeature('kroegentocht');
    try {
        return await fetchPubCrawlSignupByIdDb(id, { paidOnly: true });
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError(
            '[kroegentocht-signup.actions.ts][getPubCrawlSignup] ',
            `Failed to fetch signup ${id}: ${typedError.message}`
        );
        throw new Error('Kon aanmelding niet ophalen');
    }
}

const executeDeletePubCrawlSignup = withBeheerAction<
    { id: number; eventId: number },
    { id: number; eventId: number },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.deletePubCrawlSignup',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'kroegentocht.signup.deleted' },
    handler: async ({ id, eventId }, ctx) => {
        await deletePubCrawlSignupDb(id);
        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);

        ctx.setAudit({
            resource: { type: 'pub_crawl_signup', id: String(id), label: `Aanmelding #${id}` },
            metadata: { event_id: eventId },
        });
        return { success: true };
    },
});

export async function deletePubCrawlSignup(
    id: number,
    eventId: number
): Promise<{ success: boolean; error?: string }> {
    return executeDeletePubCrawlSignup({ id, eventId });
}

const executeUpdatePubCrawlSignup = withBeheerAction<
    { id: number; eventId: number; data: Partial<PubCrawlSignup> },
    { id: number; eventId: number; data: Partial<PubCrawlSignup> },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.updatePubCrawlSignup',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'kroegentocht.signup.updated' },
    handler: async ({ id, eventId, data }, ctx) => {
        const allowedFields = ['payment_status', 'association', 'name', 'email', 'group_name'];
        const filteredData = Object.fromEntries(
            Object.entries(data).filter(([key]) => allowedFields.includes(key))
        );

        if (Object.keys(filteredData).length === 0) {
            return { success: false, error: 'Geen geldige velden om bij te werken' };
        }

        await updatePubCrawlSignupDb(id, filteredData);
        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);

        ctx.setAudit({
            resource: { type: 'pub_crawl_signup', id: String(id), label: `Aanmelding #${id}` },
            after: {
                ...('payment_status' in filteredData && { payment_status: filteredData.payment_status }),
                ...('association' in filteredData && { association: filteredData.association }),
                ...('group_name' in filteredData && { group_name: filteredData.group_name }),
            },
            metadata: { event_id: eventId, updated_fields: Object.keys(filteredData) },
        });
        return { success: true };
    },
});

export async function updatePubCrawlSignup(
    id: number,
    eventId: number,
    data: Partial<PubCrawlSignup>
): Promise<{ success: boolean; error?: string }> {
    return executeUpdatePubCrawlSignup({ id, eventId, data });
}

const executeTogglePubCrawlTicketCheckIn = withBeheerAction<
    { ticketId: number; currentStatus: boolean; eventId: number },
    { ticketId: number; currentStatus: boolean; eventId: number },
    { success: boolean; newStatus?: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.togglePubCrawlTicketCheckIn',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Inchecken mislukt',
    audit: { action: 'kroegentocht.ticket.checked_in' },
    handler: async ({ ticketId, currentStatus, eventId }, ctx) => {
        const newStatus = !currentStatus;

        const ticketRows = await db
            .select({
                id: schema.pub_crawl_tickets.id,
                paymentStatus: schema.pub_crawl_signups.payment_status,
                eventId: schema.pub_crawl_signups.pub_crawl_event_id,
            })
            .from(schema.pub_crawl_tickets)
            .innerJoin(schema.pub_crawl_signups, eq(schema.pub_crawl_tickets.signup_id, schema.pub_crawl_signups.id))
            .where(eq(schema.pub_crawl_tickets.id, BigInt(ticketId)))
            .limit(1);

        const ticket = ticketRows.at(0);
        if (!ticket || Number(ticket.eventId) !== eventId) {
            return { success: false, error: 'Ticket niet gevonden voor deze kroegentocht.' };
        }

        if (!canTogglePaidCheckIn(ticket.paymentStatus, newStatus)) {
            return { success: false, error: 'Dit ticket is niet betaald en kan niet worden ingecheckt.' };
        }

        const now = newStatus ? new Date().toISOString() : null;

        await db
            .update(schema.pub_crawl_tickets)
            .set({
                checked_in: newStatus,
                checked_in_at: now,
            })
            .where(eq(schema.pub_crawl_tickets.id, BigInt(ticketId)));

        ctx.setAudit({
            resource: { type: 'pub_crawl_ticket', id: String(ticketId), label: `Ticket #${ticketId}` },
            before: { checked_in: currentStatus },
            after: { checked_in: newStatus },
            metadata: { event_id: eventId },
        });

        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);
        return { success: true, newStatus };
    },
});

export async function togglePubCrawlTicketCheckIn(
    ticketId: number,
    currentStatus: boolean,
    eventId: number
): Promise<{ success: boolean; newStatus?: boolean; error?: string }> {
    return executeTogglePubCrawlTicketCheckIn({ ticketId, currentStatus, eventId });
}

const executeUpdatePubCrawlTickets = withBeheerAction<
    { signupId: number; eventId: number; tickets: { id: number; name: string; initial: string }[] },
    { signupId: number; eventId: number; tickets: { id: number; name: string; initial: string }[] },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.updatePubCrawlTickets',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Bijwerken tickets mislukt',
    audit: { action: 'kroegentocht.ticket.updated' },
    handler: async ({ signupId, eventId, tickets }, ctx) => {
        const { updatePubCrawlTicketDb } = await import(
            '@/server/internal/kroegentocht/kroegentocht-ticket-db.utils'
        );

        for (const ticket of tickets) {
            await updatePubCrawlTicketDb(ticket.id, { name: ticket.name, initial: ticket.initial });
        }

        const nameInitials = JSON.stringify(tickets.map((t) => ({ name: t.name, initial: t.initial })));
        await updatePubCrawlSignupDb(signupId, { name_initials: nameInitials });

        ctx.setAudit({
            resource: { type: 'pub_crawl_signup', id: String(signupId), label: `Aanmelding #${signupId}` },
            metadata: { event_id: eventId, ticket_count: tickets.length },
        });

        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);
        return { success: true };
    },
});

export async function updatePubCrawlTickets(
    signupId: number,
    eventId: number,
    tickets: { id: number; name: string; initial: string }[]
): Promise<{ success: boolean; error?: string }> {
    return executeUpdatePubCrawlTickets({ signupId, eventId, tickets });
}

const executeDeletePubCrawlTicket = withBeheerAction<
    { ticketId: number; signupId: number; eventId: number },
    { ticketId: number; signupId: number; eventId: number },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.deletePubCrawlTicket',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Verwijderen ticket mislukt',
    audit: { action: 'kroegentocht.ticket.deleted' },
    handler: async ({ ticketId, signupId, eventId }, ctx) => {
        await db.delete(schema.pub_crawl_tickets).where(eq(schema.pub_crawl_tickets.id, BigInt(ticketId)));

        const remainingTickets = await db
            .select({
                name: schema.pub_crawl_tickets.name,
                initial: schema.pub_crawl_tickets.initial,
            })
            .from(schema.pub_crawl_tickets)
            .where(eq(schema.pub_crawl_tickets.signup_id, signupId));

        const amountTickets = remainingTickets.length;
        const nameInitials = JSON.stringify(remainingTickets.map((t) => ({ name: t.name, initial: t.initial })));

        await db
            .update(schema.pub_crawl_signups)
            .set({
                amount_tickets: amountTickets,
                name_initials: nameInitials,
            })
            .where(eq(schema.pub_crawl_signups.id, signupId));

        ctx.setAudit({
            resource: { type: 'pub_crawl_ticket', id: String(ticketId), label: `Ticket #${ticketId}` },
            after: { remaining_tickets: amountTickets },
            metadata: { event_id: eventId, signup_id: signupId },
        });

        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);
        return { success: true };
    },
});

export async function deletePubCrawlTicket(
    ticketId: number,
    signupId: number,
    eventId: number
): Promise<{ success: boolean; error?: string }> {
    return executeDeletePubCrawlTicket({ ticketId, signupId, eventId });
}

const executeDistributePubCrawlSignups = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-kroegentocht-signup.distributePubCrawlSignups',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Verdelen over groepen mislukt.',
    audit: { action: 'kroegentocht.signup.distributed' },
    handler: async (eventId, ctx) => {
        const { getPubCrawlEvent } = await import('./beheer-kroegentocht-event.actions');
        const event = await getPubCrawlEvent(eventId);
        const eventGroups = (event.groups || []) as unknown[];
        const groups: string[] = eventGroups
            .map((g: unknown): string => {
                if (typeof g === 'string') return g;
                if (g && typeof g === 'object' && 'name' in g) {
                    return String((g as { name: unknown }).name || '');
                }
                return '';
            })
            .filter((name): name is string => name !== '');
        if (groups.length === 0) {
            return {
                success: false,
                error: 'Geen groepen gedefinieerd voor dit event. Voeg eerst groepen toe in de event details.',
            };
        }

        const signups = await fetchPubCrawlSignupsDb(eventId);
        const paidSignups = signups.filter((s) => s.payment_status === 'paid');

        if (paidSignups.length === 0) {
            return { success: false, error: 'Geen betaalde aanmeldingen gevonden om te verdelen.' };
        }

        const groupTicketCounts = new Map<string, number>(groups.map((g) => [g, 0]));
        const sortedSignups = [...paidSignups].sort((a, b) => b.amount_tickets - a.amount_tickets);

        for (const signup of sortedSignups) {
            if (!signup.id) continue;

            let bestGroup = groups[0];
            let minTickets = Infinity;

            for (const group of groups) {
                const count = groupTicketCounts.get(group) || 0;
                if (count < minTickets) {
                    minTickets = count;
                    bestGroup = group;
                }
            }

            await updatePubCrawlSignupDb(Number(signup.id), { group_name: bestGroup });
            groupTicketCounts.set(bestGroup, minTickets + signup.amount_tickets);
        }

        ctx.setAudit({
            resource: { type: 'pub_crawl_event', id: String(eventId), label: event.name || `Kroegentocht #${eventId}` },
            metadata: { event_id: eventId, distributed_signups: sortedSignups.length, group_count: groups.length },
        });

        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);
        return { success: true };
    },
});

export async function distributePubCrawlSignups(eventId: number): Promise<{ success: boolean; error?: string }> {
    return executeDistributePubCrawlSignups(eventId);
}

const executeSavePubCrawlGroupsAssignment = withBeheerAction<
    { eventId: number; assignments: { signupId: number; groupName: string | null }[] },
    { eventId: number; assignments: { signupId: number; groupName: string | null }[] },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.savePubCrawlGroupsAssignment',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Groepsindeling opslaan mislukt.',
    audit: { action: 'kroegentocht.signup.groups_assigned' },
    handler: async ({ eventId, assignments }, ctx) => {
        for (const item of assignments) {
            await updatePubCrawlSignupDb(item.signupId, { group_name: item.groupName });
        }

        ctx.setAudit({
            resource: { type: 'pub_crawl_event', id: String(eventId), label: `Kroegentocht #${eventId}` },
            metadata: { event_id: eventId, assigned_count: assignments.length },
        });

        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);
        return { success: true };
    },
});

export async function savePubCrawlGroupsAssignment(
    eventId: number,
    assignments: { signupId: number; groupName: string | null }[]
): Promise<{ success: boolean; error?: string }> {
    return executeSavePubCrawlGroupsAssignment({ eventId, assignments });
}

interface ManualPubCrawlSignupData {
    name: string;
    email: string;
    association?: string;
    initial?: string;
    group_name?: string | null;
}

const executeCreateManualPubCrawlSignup = withBeheerAction<
    { eventId: number; data: ManualPubCrawlSignupData },
    { eventId: number; data: ManualPubCrawlSignupData },
    { success: boolean; signupId?: number; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.createManualPubCrawlSignup',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Handmatig toevoegen mislukt',
    audit: { action: 'kroegentocht.signup.created' },
    handler: async ({ eventId, data }, ctx) => {
        const trimmedName = data.name.trim();
        const trimmedEmail = (data.email || '').trim();

        if (!trimmedName) {
            return { success: false, error: 'Naam is verplicht' };
        }

        const rawInitial = data.initial?.trim();
        const initial = rawInitial ? rawInitial.toUpperCase() : trimmedName.charAt(0).toUpperCase();
        const nameInitials = JSON.stringify([{ name: trimmedName, initial }]);

        const { createPubCrawlSignupDb } = await import(
            '@/server/internal/kroegentocht/kroegentocht-signup-db.utils'
        );
        const { createPubCrawlTicketsDb } = await import(
            '@/server/internal/kroegentocht/kroegentocht-ticket-db.utils'
        );

        const signupId = await createPubCrawlSignupDb({
            name: trimmedName,
            email: trimmedEmail,
            association: data.association?.trim() || '',
            amount_tickets: 1,
            name_initials: nameInitials,
            pub_crawl_event_id: eventId,
            payment_status: 'paid',
            directus_relations: null,
        });

        if (data.group_name) {
            await updatePubCrawlSignupDb(signupId, { group_name: data.group_name });
        }

        await createPubCrawlTicketsDb(signupId, [
            {
                name: trimmedName,
                initial,
                qr_token: crypto.randomUUID(),
            },
        ]);

        ctx.setAudit({
            resource: { type: 'pub_crawl_signup', id: String(signupId), label: `Aanmelding #${signupId}` },
            after: {
                event_id: eventId,
                association: data.association?.trim() || '',
                group_name: data.group_name ?? null,
                amount_tickets: 1,
                payment_status: 'paid',
            },
        });

        revalidateTag(`signups-${eventId}`, 'max');
        scheduleKroegSheetSync(eventId);
        return { success: true, signupId };
    },
});

export async function createManualPubCrawlSignup(
    eventId: number,
    data: ManualPubCrawlSignupData
): Promise<{ success: boolean; signupId?: number; error?: string }> {
    return executeCreateManualPubCrawlSignup({ eventId, data });
}

const executeSyncPubCrawlGoogleSheet = withBeheerAction<
    number,
    number,
    { success: boolean; url?: string | null; error?: string }
>({
    actionName: 'beheer-kroegentocht-signup.syncPubCrawlGoogleSheet',
    feature: 'kroegentocht',
    requireLeader: true,
    leaderErrorMessage: 'Alleen de feestcommissieleiding, bestuur of ICT mogen de Google Sheet synchroniseren.',
    fallbackErrorMessage: 'Synchroniseren met Google Sheet mislukt',
    audit: { action: 'kroegentocht.sheet.synced' },
    handler: async (eventId, ctx) => {
        if (!canExportFeature(ctx.user.committees, 'kroegentocht')) {
            return {
                success: false,
                error: 'Alleen de feestcommissieleiding, bestuur of ICT mogen de Google Sheet synchroniseren.',
            };
        }
        const url = await getKroegSheetUrl(eventId).catch(() => null);
        try {
            const res = await syncKroegSheetNow(eventId);
            ctx.setAudit({
                resource: { type: 'pub_crawl_event', id: String(eventId), label: `Kroegentocht #${eventId}` },
                metadata: { event_id: eventId, synced: res.synced },
            });
            return { success: res.synced, url, error: res.reason };
        } catch (error: unknown) {
            safeConsoleError('[kroegentocht-signup.actions.ts][syncPubCrawlGoogleSheet] ', error);
            const msg = error instanceof Error ? error.message : '';
            if (msg.includes(': 403')) {
                const account = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? 'het service-account';
                return {
                    success: false,
                    url,
                    error: `Geen toegang tot de sheet. Deel de sheet als Bewerker met ${account}`,
                };
            }
            if (msg.includes(': 404')) {
                return {
                    success: false,
                    url,
                    error: 'Google Sheet niet gevonden. Controleer de link bij de kroegentocht.',
                };
            }
            if (msg.includes('token request failed')) {
                return {
                    success: false,
                    url,
                    error: 'Inloggen bij Google mislukt. Controleer de service-account-gegevens in .env.',
                };
            }
            if (msg.includes('fetch failed') || (error instanceof Error && error.name === 'TimeoutError')) {
                return {
                    success: false,
                    url,
                    error: 'Google is tijdelijk niet bereikbaar. Probeer het zo opnieuw; de automatische sync probeert het zelf ook nog.',
                };
            }
            return { success: false, url, error: 'Synchroniseren met Google Sheet mislukt' };
        }
    },
});

export async function syncPubCrawlGoogleSheet(
    eventId: number
): Promise<{ success: boolean; url?: string | null; error?: string }> {
    return executeSyncPubCrawlGoogleSheet(eventId);
}

const exportPubCrawlCsvSchema = z.object({
    eventId: z.coerce.number().int().positive(),
});

const executeExportPubCrawlGroupsCsv = withBeheerAction<
    { eventId: number },
    { eventId: number },
    CsvExportResult | ActionFailureResult
>({
    actionName: 'beheer-kroegentocht-signup.exportPubCrawlGroupsCsvAction',
    feature: 'kroegentocht',
    requireLeader: true,
    leaderErrorMessage: 'Alleen de feestcommissieleiding, bestuur of ICT mogen kroegentochtgegevens exporteren.',
    schema: exportPubCrawlCsvSchema,
    validationErrorMessage: 'Ongeldig kroegentocht-ID.',
    fallbackErrorMessage: 'Exporteren van kroegentocht-groepen mislukt.',
    audit: { action: 'kroegentocht.export.downloaded' },
    handler: async ({ eventId }, ctx) => {
        if (!canExportFeature(ctx.user.committees, 'kroegentocht')) {
            return {
                success: false,
                error: 'Alleen de feestcommissieleiding, bestuur of ICT mogen kroegentochtgegevens exporteren.',
            };
        }

        const eventRow = (
            await db
                .select({ name: schema.pub_crawl_events.name })
                .from(schema.pub_crawl_events)
                .where(eq(schema.pub_crawl_events.id, eventId))
                .limit(1)
        ).at(0);

        if (!eventRow) {
            return { success: false, error: 'Kroegentocht niet gevonden.' };
        }

        const rows = await getKroegGroupRowsForCsv(eventId);
        // Puntkomma als scheidingsteken: opent direct goed in Nederlandse Excel.
        const csv = serializeCsvRows(rows, { delimiter: ';', lineEnding: '\r\n' });
        const safeName = (eventRow.name || `event-${eventId}`).replace(/[^a-z0-9]/gi, '-').toLowerCase();
        const dateStr = new Date().toISOString().split('T')[0];
        const filename = `kroegentocht-${safeName}-${dateStr}.csv`;

        ctx.setAudit({
            resource: { type: 'pub_crawl_event', id: String(eventId), label: eventRow.name || `Kroegentocht #${eventId}` },
            metadata: { event_id: eventId, row_count: rows.length },
        });

        return { success: true, csv, filename, rowCount: rows.length };
    },
});

export async function exportPubCrawlGroupsCsvAction(
    eventId: number
): Promise<CsvExportResult | ActionFailureResult> {
    return executeExportPubCrawlGroupsCsv({ eventId });
}

export interface BeheerPubCrawlTicket {
    id: number;
    name: string;
    initial: string;
    checkedIn: boolean;
}

export async function getPubCrawlTicketsByEvent(
    eventId: number
): Promise<Record<number, BeheerPubCrawlTicket[]>> {
    await requireBeheerFeature('kroegentocht');
    const rows = await db
        .select({
            id: schema.pub_crawl_tickets.id,
            signupId: schema.pub_crawl_tickets.signup_id,
            name: schema.pub_crawl_tickets.name,
            initial: schema.pub_crawl_tickets.initial,
            checkedIn: schema.pub_crawl_tickets.checked_in,
        })
        .from(schema.pub_crawl_tickets)
        .innerJoin(schema.pub_crawl_signups, eq(schema.pub_crawl_tickets.signup_id, schema.pub_crawl_signups.id))
        .where(and(eq(schema.pub_crawl_signups.pub_crawl_event_id, eventId), paidPubCrawlSignupWhere()))
        .orderBy(asc(schema.pub_crawl_tickets.id));

    const bySignup: Record<number, BeheerPubCrawlTicket[]> = {};
    for (const r of rows) {
        if (r.signupId === null) continue;
        (bySignup[r.signupId] ??= []).push({
            id: Number(r.id),
            name: r.name ?? '',
            initial: r.initial ?? '',
            checkedIn: !!r.checkedIn,
        });
    }
    return bySignup;
}

const executeResendPubCrawlTicketEmail = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-kroegentocht-signup.resendPubCrawlTicketEmail',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Ticketmail kon niet worden klaargezet. Probeer het later opnieuw.',
    audit: { action: 'kroegentocht.ticket.email_resent' },
    handler: async (signupId, ctx) => {
        if (!Number.isSafeInteger(signupId) || signupId <= 0) {
            return { success: false, error: 'Ongeldige aanmelding' };
        }

        const signup = await db
            .select({
                name: schema.pub_crawl_signups.name,
                email: schema.pub_crawl_signups.email,
                paymentStatus: schema.pub_crawl_signups.payment_status,
                amountTickets: schema.pub_crawl_signups.amount_tickets,
                eventName: schema.pub_crawl_events.name,
                whatsappCommunityUrl: schema.pub_crawl_events.whatsapp_community_url,
            })
            .from(schema.pub_crawl_signups)
            .leftJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
            .where(eq(schema.pub_crawl_signups.id, signupId))
            .limit(1)
            .then((rows) => rows.at(0));

        if (!signup) return { success: false, error: 'Aanmelding niet gevonden' };
        if (signup.paymentStatus !== 'paid') {
            return { success: false, error: 'Alleen betaalde aanmeldingen kunnen tickets ontvangen' };
        }
        const email = z.string().email().safeParse(signup.email?.trim());
        if (!email.success) return { success: false, error: 'De aanmelding heeft geen geldig e-mailadres' };

        const tickets = await db
            .select({
                name: schema.pub_crawl_tickets.name,
                qrToken: schema.pub_crawl_tickets.qr_token,
            })
            .from(schema.pub_crawl_tickets)
            .where(eq(schema.pub_crawl_tickets.signup_id, signupId));
        if (!tickets.length || tickets.length !== signup.amountTickets || tickets.some((ticket) => !ticket.qrToken)) {
            return { success: false, error: 'Tickets ontbreken of zijn onvolledig. Controleer de aanmelding.' };
        }

        const mailUrl = process.env.MAIL_SERVICE_URL;
        const token = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
        if (!mailUrl || !token) throw new Error('Mail service configuration missing');

        const response = await fetch(`${mailUrl}/api/mail/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(15000),
            body: JSON.stringify({
                to: email.data,
                templateId: 'pub_crawl_ticket',
                data: {
                    firstName: (signup.name || 'Deelnemer').split(' ')[0],
                    email: email.data,
                    signupId,
                    eventName: signup.eventName || 'Kroegentocht',
                    whatsappCommunityUrl: signup.whatsappCommunityUrl,
                    totalTickets: tickets.length,
                    tickets: tickets.map((ticket) => ({
                        name: ticket.name,
                        qrToken: ticket.qrToken,
                    })),
                },
            }),
        });
        if (!response.ok) throw new Error(`Mail service returned ${response.status}`);

        ctx.setAudit({
            resource: { type: 'pub_crawl_signup', id: String(signupId), label: `Aanmelding #${signupId}` },
            metadata: {
                event_name: signup.eventName || 'Kroegentocht',
                ticket_count: tickets.length,
            },
        });
        return { success: true };
    },
});

export async function resendPubCrawlTicketEmail(signupId: number): Promise<{ success: boolean; error?: string }> {
    return executeResendPubCrawlTicketEmail(signupId);
}
