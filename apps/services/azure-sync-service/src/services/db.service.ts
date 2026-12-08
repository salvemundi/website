import { db, schema } from '@salvemundi/db';
import { eq, sql, and, isNotNull, isNull, inArray, asc } from 'drizzle-orm';
import { safeConsoleError } from '../utils/logger.js';
import { getAmsterdamDateString, type PubCrawlSignupWithTickets } from './event-reminder.utils.js';

export class DbService {
    static async getUserById(id: string): Promise<typeof schema.directus_users.$inferSelect | null> {
        const rows = await db.select().from(schema.directus_users).where(eq(schema.directus_users.id, id)).limit(1);
        return rows[0] || null;
    }

    static async getUserByEntraId(entraId: string): Promise<typeof schema.directus_users.$inferSelect | null> {
        const rows = await db.select().from(schema.directus_users).where(eq(schema.directus_users.entra_id, entraId)).limit(1);
        return rows[0] || null;
    }

    static async getUserByEmail(email: string): Promise<typeof schema.directus_users.$inferSelect | null> {
        const rows = await db.select()
            .from(schema.directus_users)
            .where(sql`LOWER(${schema.directus_users.email}) = ${email.toLowerCase()}`)
            .limit(1);
        return rows[0] || null;
    }

    static async hasPaymentBeenProcessed(paymentId: string): Promise<boolean> {
        if (!paymentId) return false;
        const rows = await db.select({ id: schema.transactions.id })
            .from(schema.transactions)
            .where(
                and(
                    eq(schema.transactions.mollie_id, paymentId),
                    isNotNull(schema.transactions.membership_processed_at)
                )
            )
            .limit(1);
        return rows.length > 0;
    }

    static async markPaymentProcessed(paymentId: string): Promise<void> {
        if (!paymentId) return;
        await db.update(schema.transactions)
            .set({ membership_processed_at: new Date().toISOString() })
            .where(
                and(
                    eq(schema.transactions.mollie_id, paymentId),
                    isNull(schema.transactions.membership_processed_at)
                )
            );
    }

    static async getTransactionByMollieId(mollieId: string): Promise<typeof schema.transactions.$inferSelect | null> {
        const rows = await db.select().from(schema.transactions).where(eq(schema.transactions.mollie_id, mollieId)).limit(1);
        return rows[0] ?? null;
    }

    static async updateUser(id: string, data: Partial<typeof schema.directus_users.$inferInsert>) {
        const result = await db.update(schema.directus_users)
            .set(data)
            .where(eq(schema.directus_users.id, id))
            .returning();
        return result[0];
    }

    static async createUser(data: typeof schema.directus_users.$inferInsert) {
        const result = await db.insert(schema.directus_users)
            .values(data)
            .returning();
        return result[0];
    }

    static async getCommitteeByAzureId(azureGroupId: string) {
        const rows = await db.select().from(schema.committees).where(eq(schema.committees.azure_group_id, azureGroupId)).limit(1);
        return rows[0] || null;
    }

    static async getAllCommittees() {
        return await db.select().from(schema.committees);
    }

    static async getCommitteeByName(name: string) {
        const rows = await db.select().from(schema.committees).where(eq(schema.committees.name, name)).limit(1);
        return rows[0] || null;
    }

    static async createCommittee(name: string) {
        const result = await db.insert(schema.committees).values({ name }).returning();
        return result[0];
    }

    static async getCommitteeMembers(userId: string) {
        return await db.select().from(schema.committee_members).where(eq(schema.committee_members.user_id, userId));
    }

    static async addMemberToCommittee(userId: string, committeeId: number, isLeader: boolean) {
        const result = await db.insert(schema.committee_members).values({
            user_id: userId,
            committee_id: committeeId,
            is_leader: isLeader,
            is_visible: true
        }).returning();
        return result[0];
    }

    static async updateCommitteeMember(id: number, data: Partial<typeof schema.committee_members.$inferInsert>) {
        const result = await db.update(schema.committee_members)
            .set(data)
            .where(eq(schema.committee_members.id, id))
            .returning();
        return result[0];
    }

    static async removeMemberFromCommittee(id: number) {
        await db.delete(schema.committee_members).where(eq(schema.committee_members.id, id));
    }

    static async getAllCommitteeMembers() {
        return await db.select().from(schema.committee_members);
    }

    static async getAllUsers() {
        return await db.select().from(schema.directus_users);
    }

    static async getUpcomingEvents(daysAhead: number, now: Date = new Date()): Promise<(typeof schema.events.$inferSelect)[]> {
        const dateStr = getAmsterdamDateString(daysAhead, now);

        return await db.select()
            .from(schema.events)
            .where(eq(schema.events.event_date, dateStr));
    }

    static async getPaidEventSignups(eventId: number): Promise<(typeof schema.event_signups.$inferSelect)[]> {
        return await db.select()
            .from(schema.event_signups)
            .where(
                and(
                    eq(schema.event_signups.event_id, eventId),
                    eq(schema.event_signups.payment_status, 'paid')
                )
            );
    }

    static async getUpcomingPubCrawlEvents(daysAhead: number, now: Date = new Date()): Promise<(typeof schema.pub_crawl_events.$inferSelect)[]> {
        const dateStr = getAmsterdamDateString(daysAhead, now);

        return await db.select()
            .from(schema.pub_crawl_events)
            .where(sql`DATE(${schema.pub_crawl_events.date}) = ${dateStr}`);
    }

    static async getPaidPubCrawlSignupsWithTickets(pubCrawlEventId: number): Promise<PubCrawlSignupWithTickets[]> {
        const signups = await db.select()
            .from(schema.pub_crawl_signups)
            .where(
                and(
                    eq(schema.pub_crawl_signups.pub_crawl_event_id, pubCrawlEventId),
                    eq(schema.pub_crawl_signups.payment_status, 'paid')
                )
            );

        if (signups.length === 0) return [];

        const signupIds = signups.map(s => s.id);
        const ticketRows = await db.select()
            .from(schema.pub_crawl_tickets)
            .where(inArray(schema.pub_crawl_tickets.signup_id, signupIds))
            .orderBy(asc(schema.pub_crawl_tickets.id));

        const ticketsBySignupId = new Map<number, (typeof schema.pub_crawl_tickets.$inferSelect)[]>();
        for (const ticket of ticketRows) {
            if (ticket.signup_id === null) continue;
            const list = ticketsBySignupId.get(ticket.signup_id);
            if (list) {
                list.push(ticket);
            } else {
                ticketsBySignupId.set(ticket.signup_id, [ticket]);
            }
        }

        return signups.map(signup => ({
            signup,
            tickets: ticketsBySignupId.get(signup.id) ?? [],
        }));
    }

    static async isFlagActive(key: string): Promise<boolean> {
        try {
            const rows = await db.select({ is_active: schema.feature_flags.is_active })
                .from(schema.feature_flags)
                .where(eq(schema.feature_flags.route_match, key))
                .limit(1);
            return rows[0] ? !!rows[0].is_active : false;
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            safeConsoleError(`[db.service.ts][isFlagActive] Error checking flag ${key}:`, message);
            return false;
        }
    }
}
