import 'server-only';

import { db, schema } from '@salvemundi/db';
import { eq, desc, sql } from 'drizzle-orm';
import { fetchUserEventSignupsDb } from '@/server/internal/activiteiten/activiteiten-db.utils';
import { fetchUserPubCrawlSignupsDb } from '@/server/internal/kroegentocht/kroegentocht-signup-db.utils';
import { buildMemberTickets, type MemberTicket } from '@/server/internal/activiteiten/member-tickets.utils';
import { safeConsoleError } from '@/server/utils/logger';

/**
 * Fetches the tickets (signups) for the current logged-in user.
 */
export async function getTicketsForEmail(email: string): Promise<MemberTicket[]> {
    try {
        const [eventSignups, pubCrawlSignups, tripSignupRows] = await Promise.all([
            fetchUserEventSignupsDb(email),
            fetchUserPubCrawlSignupsDb(email),
            db.select({
                id: schema.trip_signups.id,
                status: schema.trip_signups.status,
                created_at: schema.trip_signups.created_at,
                first_name: schema.trip_signups.first_name,
                last_name: schema.trip_signups.last_name,
                trip_id: schema.trips.id,
                trip_name: schema.trips.name,
                trip_event_date: schema.trips.start_date,
            })
                .from(schema.trip_signups)
                .leftJoin(schema.trips, eq(schema.trip_signups.trip_id, schema.trips.id))
                .where(sql`LOWER(${schema.trip_signups.email}) = LOWER(${email})`)
                .orderBy(desc(schema.trip_signups.created_at)),
        ]);

        return buildMemberTickets(eventSignups, pubCrawlSignups, tripSignupRows);
    } catch (error: unknown) {
        safeConsoleError('[ticket.actions.ts][getMyTickets] Failed to fetch tickets:', error);
        throw error;
    }
}
