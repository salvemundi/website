import 'server-only';
import { db, schema } from '@salvemundi/db';
import { paidPubCrawlSignupWhere } from '@salvemundi/db/payment-visibility';
import { and, eq, desc, asc, inArray } from 'drizzle-orm';
import { pubCrawlSignupSchema, enrichedPubCrawlSignupSchema, type PubCrawlSignup, type PubCrawlTicket } from '@salvemundi/validations/schema/pub-crawl.zod';
import { type EnrichedPubCrawlSignup } from './kroegentocht-types';
import { signupOwnerWhere, type SignupOwner } from '@/server/internal/leden/signup-owner';
import { safeConsoleError } from '@/shared/lib/logger';

function parseParticipants(nameInitials: unknown, context: string): { name: string; initial: string }[] {
    if (!nameInitials) return [];
    if (Array.isArray(nameInitials)) {
        return nameInitials as { name: string; initial: string }[];
    }
    if (typeof nameInitials === 'string') {
        try {
            const parsed = JSON.parse(nameInitials) as unknown;
            return Array.isArray(parsed)
                ? (parsed as { name: string; initial: string }[])
                : [parsed as { name: string; initial: string }];
        } catch (error) {
            safeConsoleError(`[signup-db.utils.ts][${context}] Error parsing name_initials:`, error);
            return [];
        }
    }
    if (typeof nameInitials === 'object') {
        return [nameInitials as { name: string; initial: string }];
    }
    return [];
}

function mapPubCrawlTickets(
    ticketRows: (typeof schema.pub_crawl_tickets.$inferSelect)[],
    participants: { name: string; initial: string }[]
): PubCrawlTicket[] {
    return ticketRows.map((t, i) => {
        const p = participants.find((_, idx) => idx === i);
        return {
            id: Number(t.id),
            signup_id: t.signup_id ?? 0,
            qr_token: t.qr_token || '',
            checked_in: !!t.checked_in,
            checked_in_at: t.checked_in_at ? String(t.checked_in_at) : null,
            created_at: t.created_at ? String(t.created_at) : null,
            updated_at: t.updated_at ? String(t.updated_at) : null,
            name: p?.name || t.name || '',
            initial: p?.initial || t.initial || '',
        };
    });
}

async function toEnrichedPubCrawlSignup(
    signup: typeof schema.pub_crawl_signups.$inferSelect,
    event: typeof schema.pub_crawl_events.$inferSelect,
    tickets: PubCrawlTicket[]
): Promise<EnrichedPubCrawlSignup> {
    const { toLocalISOString } = await import('@/lib/utils/date-utils');
    return enrichedPubCrawlSignupSchema.parse({
        ...signup,
        id: Number(signup.id),
        pub_crawl_event_id: {
            id: event.id,
            name: event.name,
            date: event.date ? toLocalISOString(event.date) : undefined,
            description: event.description ?? undefined,
            image: event.image ?? undefined
        },
        tickets
    });
}

export async function fetchPubCrawlSignupsDb(eventId: number): Promise<(PubCrawlSignup & { participants: { name: string, initial: string }[] })[]> {
    const rows = await db
        .select()
        .from(schema.pub_crawl_signups)
        .where(and(eq(schema.pub_crawl_signups.pub_crawl_event_id, eventId), paidPubCrawlSignupWhere()))
        .orderBy(desc(schema.pub_crawl_signups.id))
        .limit(1000);

    return rows.map(raw => {
        const participants = parseParticipants(raw.name_initials, 'fetchPubCrawlSignupsDb');

        const parsedSignup = pubCrawlSignupSchema.safeParse({
            ...raw,
            id: Number(raw.id),
            pub_crawl_event_id: Number(raw.pub_crawl_event_id)
        });

        if (!parsedSignup.success) {
            safeConsoleError('[signup-db.utils.ts][fetchPubCrawlSignupsDb] Parse failed for row id=' + String(raw.id), parsedSignup.error.flatten());
        }

        const signupData = parsedSignup.success ? parsedSignup.data : {
            ...raw,
            id: Number(raw.id),
            name: raw.name || '',
            email: raw.email ?? '',
            association: raw.association || '',
            amount_tickets: raw.amount_tickets || 1,
            pub_crawl_event_id: Number(raw.pub_crawl_event_id),
            name_initials: raw.name_initials || '',
            payment_status: (['open', 'paid', 'failed', 'canceled', 'expired'] as const).includes(raw.payment_status as PubCrawlSignup['payment_status']) ? (raw.payment_status as PubCrawlSignup['payment_status']) : 'open',
            directus_relations: raw.directus_relations ?? null,
            website: undefined,
            group_name: raw.group_name ?? null
        };

        return {
            ...signupData,
            participants
        };
    });
}

export async function fetchPubCrawlSignupByIdDb(
    signupId: number,
    options?: { paidOnly?: boolean }
): Promise<EnrichedPubCrawlSignup | null> {
    const whereClause = options?.paidOnly
        ? and(eq(schema.pub_crawl_signups.id, signupId), paidPubCrawlSignupWhere())
        : eq(schema.pub_crawl_signups.id, signupId);

    const rows = await db.select({
        s: schema.pub_crawl_signups,
        e: schema.pub_crawl_events
    }).from(schema.pub_crawl_signups)
      .innerJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
      .where(whereClause)
      .limit(1);

    if (rows.length === 0) return null;

    const signup = rows[0].s;
    const event = rows[0].e;
    
    const ticketRows = await db.select().from(schema.pub_crawl_tickets).where(eq(schema.pub_crawl_tickets.signup_id, Number(signup.id))).orderBy(asc(schema.pub_crawl_tickets.id));
    const participants = parseParticipants(signup.name_initials, 'fetchPubCrawlSignupByIdDb');
    const tickets = mapPubCrawlTickets(ticketRows, participants);

    return toEnrichedPubCrawlSignup(signup, event, tickets);
}

export async function fetchUserPubCrawlSignupsDb(owner: SignupOwner): Promise<EnrichedPubCrawlSignup[]> {
    const rows = await db.select({
        s: schema.pub_crawl_signups,
        e: schema.pub_crawl_events
    }).from(schema.pub_crawl_signups)
      .innerJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
      .where(and(signupOwnerWhere(schema.pub_crawl_signups, owner), paidPubCrawlSignupWhere()))
      .orderBy(desc(schema.pub_crawl_signups.created_at));

    if (rows.length === 0) return [];

    const signupIds = rows.map(row => Number(row.s.id));
    const allTicketRows = await db
        .select()
        .from(schema.pub_crawl_tickets)
        .where(inArray(schema.pub_crawl_tickets.signup_id, signupIds))
        .orderBy(asc(schema.pub_crawl_tickets.id));

    const ticketsBySignupId = new Map<number, (typeof schema.pub_crawl_tickets.$inferSelect)[]>();
    for (const ticketRow of allTicketRows) {
        const sid = Number(ticketRow.signup_id);
        const list = ticketsBySignupId.get(sid);
        if (list) {
            list.push(ticketRow);
        } else {
            ticketsBySignupId.set(sid, [ticketRow]);
        }
    }

    return Promise.all(rows.map(row => {
        const signupId = Number(row.s.id);
        const participants = parseParticipants(row.s.name_initials, 'fetchUserPubCrawlSignupsDb');
        const tickets = mapPubCrawlTickets(ticketsBySignupId.get(signupId) ?? [], participants);
        return toEnrichedPubCrawlSignup(row.s, row.e, tickets);
    }));
}

export async function createPubCrawlSignupDb(data: {
    name: string;
    email: string;
    association?: string;
    amount_tickets: number;
    name_initials?: string;
    pub_crawl_event_id: number;
    payment_status?: string;
    directus_relations?: string | null;
}): Promise<number> {
    let directusRelations = data.directus_relations ?? null;
    if (directusRelations) {
        const userExists = await db.select({ id: schema.directus_users.id })
            .from(schema.directus_users)
            .where(eq(schema.directus_users.id, directusRelations))
            .limit(1);
        if (userExists.length === 0) {
            directusRelations = null;
        }
    }

    const result = await db.insert(schema.pub_crawl_signups).values({
        ...data,
        directus_relations: directusRelations,
        name_initials: data.name_initials ?? null,
        created_at: new Date().toISOString()
    }).returning({ id: schema.pub_crawl_signups.id });

    const id = result[0]?.id;
    if (!id) throw new Error('Insert failed');
    return Number(id);
}

export async function updatePubCrawlSignupDb(id: number, data: Partial<PubCrawlSignup>): Promise<void> {
    if (Object.keys(data).length === 0) return;
    await db.update(schema.pub_crawl_signups).set(data as NonNullable<unknown>).where(eq(schema.pub_crawl_signups.id, id));
}

export async function deletePubCrawlSignupDb(id: number): Promise<void> {
    await db.delete(schema.pub_crawl_signups).where(eq(schema.pub_crawl_signups.id, id));
}


