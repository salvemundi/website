'use server';

import 'server-only';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import { and, eq, sql } from 'drizzle-orm';
import { revalidateTag } from 'next/cache';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { checkRateLimit } from '@/server/utils/ratelimit';
import { getPubCrawlScanner } from '@/server/queries/kroegentocht/public-kroegentocht.queries';

const key = (eventId: number) => `kroegentocht-scanner:event:${eventId}`;

const scanPubCrawlTicketSchema = z.object({
    eventId: z.number().int().positive(),
    group: z.string().trim().min(1).max(120),
    token: z.string().trim().min(1).max(255),
});

export async function getPubCrawlScannerEnabled(eventId: number) {
    await requireBeheerFeature('kroegentocht');
    return !!(await getPubCrawlScanner(eventId));
}

const executeSetPubCrawlScannerEnabled = withBeheerAction<
    { eventId: number; enabled: boolean },
    { eventId: number; enabled: boolean },
    { success: true; enabled: boolean } | { success: false; error: string }
>({
    actionName: 'kroegentocht-scanner.setPubCrawlScannerEnabled',
    feature: 'kroegentocht',
    fallbackErrorMessage: 'Instellen van scanner mislukt.',
    audit: { action: 'kroegentocht.scanner.toggled' },
    handler: async ({ eventId, enabled }, ctx) => {
        if (!Number.isSafeInteger(eventId) || eventId < 1 || typeof enabled !== 'boolean') {
            return { success: false, error: 'Ongeldige instelling' };
        }
        // Serialize creation as route_match has no unique constraint.
        const txResult = await db.transaction(async (tx): Promise<{ notFound: true } | { notFound: false; previousEnabled: boolean }> => {
            await tx.execute(sql`select pg_advisory_xact_lock(72831, ${eventId})`);
            const events = await tx
                .select({ id: schema.pub_crawl_events.id })
                .from(schema.pub_crawl_events)
                .where(eq(schema.pub_crawl_events.id, eventId));
            const event = events.at(0);
            if (!event) {
                return { notFound: true };
            }
            const flags = await tx
                .select()
                .from(schema.feature_flags)
                .where(eq(schema.feature_flags.route_match, key(eventId)))
                .limit(1);
            const flag = flags.at(0);
            const previousEnabled = Boolean(flag?.is_active);
            if (flag) {
                await tx
                    .update(schema.feature_flags)
                    .set({ is_active: enabled })
                    .where(eq(schema.feature_flags.id, flag.id));
            } else {
                await tx
                    .insert(schema.feature_flags)
                    .values({ name: `Kroegentocht scanner ${eventId}`, route_match: key(eventId), is_active: enabled });
            }
            return { notFound: false, previousEnabled };
        });
        if (txResult.notFound) {
            return { success: false, error: 'Evenement niet gevonden' };
        }

        ctx.setAudit({
            resource: { type: 'pub_crawl_scanner', id: String(eventId), label: `Scanner kroegentocht #${eventId}` },
            before: { enabled: txResult.previousEnabled },
            after: { enabled },
            metadata: { event_id: eventId },
        });
        return { success: true, enabled };
    },
});

export async function setPubCrawlScannerEnabled(
    eventId: number,
    enabled: boolean
): Promise<{ success: true; enabled: boolean } | { success: false; error: string }> {
    return executeSetPubCrawlScannerEnabled({ eventId, enabled });
}

export async function scanPubCrawlTicket(eventId: number, group: string, token: string) {
    const rateLimitResult = await checkRateLimit('kroegentocht-scan', 60, 60, 'Te veel scans. Probeer het over een minuut opnieuw.');
    if (!rateLimitResult.success) return { status: 'error', message: rateLimitResult.error };

    const parsed = scanPubCrawlTicketSchema.safeParse({ eventId, group, token });
    if (!parsed.success) return { status: 'error', message: 'Ongeldige scan-invoer.' };

    const scanner = await getPubCrawlScanner(parsed.data.eventId);
    if (!scanner) return { status: 'inactive', message: 'De scanner is gedeactiveerd.' };
    if (!scanner.groups.includes(parsed.data.group)) return { status: 'error', message: 'Kies eerst je groep.' };
    const tickets = schema.pub_crawl_tickets;
    const signups = schema.pub_crawl_signups;
    const rows = await db.select({ id: tickets.id, name: tickets.name, checkedIn: tickets.checked_in, group: signups.group_name, payment: signups.payment_status }).from(tickets)
        .innerJoin(signups, eq(tickets.signup_id, signups.id))
        .where(and(eq(tickets.qr_token, parsed.data.token), eq(signups.pub_crawl_event_id, parsed.data.eventId))).limit(1);
    const row = rows.at(0);
    if (!row) return { status: 'error', message: 'Geen ticket gevonden voor deze kroegentocht.' };
    if (row.payment !== 'paid') return { status: 'error', message: 'Ticket is niet betaald.' };
    const name = row.name || 'Deelnemer';
    if (row.group !== group) return { status: 'wrong-group', message: `${name}: geldig ticket, maar ${row.group ? `hoort bij groep ${row.group}` : 'nog niet ingedeeld in een groep'}. Niet ingecheckt.` };
    // Conditional update prevents two scanners from admitting the same ticket.
    const updated = await db.update(tickets).set({ checked_in: true, checked_in_at: new Date().toISOString() })
        .where(and(eq(tickets.id, row.id), sql`${tickets.checked_in} is not true`)).returning({ id: tickets.id });
    if (!updated.length) return { status: 'duplicate', message: `${name}: geldig ticket voor groep ${group}, maar al ingecheckt.` };
    revalidateTag(`signups-${eventId}`, 'max');
    return { status: 'success', message: `${name}: geldig ticket, hoort bij groep ${group}. Ingecheckt!` };
}
