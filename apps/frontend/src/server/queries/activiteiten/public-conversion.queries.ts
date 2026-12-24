import 'server-only';

import { unstable_cache } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';
import { toLocalISOString } from '@/lib/utils/date-utils';
import { activeEventSignupWhere } from '@/server/internal/activiteiten/activiteiten-db.utils';
import { safeConsoleError } from '@/server/utils/logger';
import {
    getAcademicYearStartIso,
    selectPaybackActivities,
    type PaybackActivityItem,
    type PublicIntroStatus,
    type RawPaybackEvent,
} from '@/shared/lib/conversion-ux';

export interface PublicConversionStats {
    eventSignupCounts: Record<number, number>;
    pubCrawlTicketCounts: Record<number, number>;
    tripSignupCounts: Record<number, number>;
    intro: PublicIntroStatus;
}

const PUBLIC_CONVERSION_CACHE_REVALIDATE_SECONDS = 120;

async function fetchPublicConversionStatsInternal(): Promise<PublicConversionStats> {
    try {
        const [
            eventCountRows,
            pubCrawlCountRows,
            tripCountRows,
            introSettingsRows,
            introSignupCountRows,
            introPlanningMinRows,
        ] = await Promise.all([
                db
                    .select({
                        event_id: schema.event_signups.event_id,
                        signup_count: sql<number>`COUNT(*)::int`,
                    })
                    .from(schema.event_signups)
                    .where(activeEventSignupWhere())
                    .groupBy(schema.event_signups.event_id),
                db
                    .select({
                        pub_crawl_event_id: schema.pub_crawl_signups.pub_crawl_event_id,
                        ticket_count: sql<number>`COALESCE(SUM(${schema.pub_crawl_signups.amount_tickets}), 0)::int`,
                    })
                    .from(schema.pub_crawl_signups)
                    .where(eq(schema.pub_crawl_signups.payment_status, 'paid'))
                    .groupBy(schema.pub_crawl_signups.pub_crawl_event_id),
                db
                    .select({
                        trip_id: schema.trip_signups.trip_id,
                        signup_count: sql<number>`COUNT(*)::int`,
                    })
                    .from(schema.trip_signups)
                    .where(inArray(schema.trip_signups.status, ['registered', 'confirmed']))
                    .groupBy(schema.trip_signups.trip_id),
                db
                    .select({
                        student_signups_open: schema.intro_settings.student_signups_open,
                    })
                    .from(schema.intro_settings)
                    .orderBy(asc(schema.intro_settings.id))
                    .limit(1),
                db
                    .select({
                        total: count(),
                    })
                    .from(schema.intro_signups),
                db
                    .select({
                        min_date: sql<string | null>`MIN(${schema.intro_planning.date})::text`,
                    })
                    .from(schema.intro_planning),
            ]);

        const eventSignupCounts: Record<number, number> = {};
        for (const row of eventCountRows) {
            eventSignupCounts[Number(row.event_id)] = Number(row.signup_count) || 0;
        }

        const pubCrawlTicketCounts: Record<number, number> = {};
        for (const row of pubCrawlCountRows) {
            if (row.pub_crawl_event_id !== null) {
                pubCrawlTicketCounts[Number(row.pub_crawl_event_id)] = Number(row.ticket_count) || 0;
            }
        }

        const tripSignupCounts: Record<number, number> = Object.fromEntries(
            tripCountRows
                .filter((row): row is { trip_id: number; signup_count: number } => row.trip_id !== null)
                .map((row) => [Number(row.trip_id), Number(row.signup_count) || 0])
        );

        const rawStartDate = introPlanningMinRows[0]?.min_date ?? null;
        const normalizedStartDate = rawStartDate ? (toLocalISOString(rawStartDate) ?? rawStartDate.slice(0, 10)) : null;

        return {
            eventSignupCounts,
            pubCrawlTicketCounts,
            tripSignupCounts,
            intro: {
                studentSignupsOpen: Boolean(introSettingsRows[0]?.student_signups_open),
                signupCount: Number(introSignupCountRows[0]?.total) || 0,
                startDate: normalizedStartDate,
            },
        };
    } catch (error: unknown) {
        safeConsoleError('[public-conversion.queries.ts][fetchPublicConversionStatsInternal] Failed:', error);
        return {
            eventSignupCounts: {},
            pubCrawlTicketCounts: {},
            tripSignupCounts: {},
            intro: {
                studentSignupsOpen: false,
                signupCount: 0,
                startDate: null,
            },
        };
    }
}

export const getCachedPublicConversionStats = unstable_cache(
    async (): Promise<PublicConversionStats> => fetchPublicConversionStatsInternal(),
    ['public:conversion-stats'],
    {
        revalidate: PUBLIC_CONVERSION_CACHE_REVALIDATE_SECONDS,
        tags: ['events', 'pub_crawl_events', 'trips', 'reis-status', 'intro_settings', 'intro_planning'],
    }
);

async function fetchMembershipPaybackEventsInternal(academicYearStart: string): Promise<RawPaybackEvent[]> {
    try {
        const rows = await db
            .select({
                id: schema.events.id,
                name: schema.events.name,
                event_date: schema.events.event_date,
                event_date_end: schema.events.event_date_end,
                price_members: schema.events.price_members,
                price_non_members: schema.events.price_non_members,
                only_members: schema.events.only_members,
                custom_url: schema.events.custom_url,
            })
            .from(schema.events)
            .where(
                and(
                    eq(schema.events.status, 'published'),
                    gte(schema.events.event_date, academicYearStart)
                )
            )
            .orderBy(asc(schema.events.event_date))
            .limit(100);

        return rows.map((row) => ({
            id: Number(row.id),
            name: row.name,
            event_date: toLocalISOString(row.event_date) ?? String(row.event_date),
            event_date_end: toLocalISOString(row.event_date_end),
            price_members: row.price_members,
            price_non_members: row.price_non_members,
            only_members: Boolean(row.only_members),
            custom_url: row.custom_url,
        }));
    } catch (error: unknown) {
        safeConsoleError('[public-conversion.queries.ts][fetchMembershipPaybackEventsInternal] Failed:', error);
        return [];
    }
}

const getCachedRawPaybackEvents = unstable_cache(
    async (academicYearStart: string): Promise<RawPaybackEvent[]> =>
        fetchMembershipPaybackEventsInternal(academicYearStart),
    ['public:membership-payback-events'],
    {
        revalidate: PUBLIC_CONVERSION_CACHE_REVALIDATE_SECONDS,
        tags: ['events'],
    }
);

export async function getCachedMembershipPaybackActivities(
    now: Date = new Date()
): Promise<PaybackActivityItem[]> {
    const academicYearStart = getAcademicYearStartIso(now);
    const rawEvents = await getCachedRawPaybackEvents(academicYearStart);
    return selectPaybackActivities(rawEvents, now);
}

function getNumericRecordValue(record: Record<number, number>, key: number): number | undefined {
    const match = Object.entries(record).find(([entryKey]) => Number(entryKey) === key);
    return match ? match[1] : undefined;
}

export function resolveActivitySignupCount(
    activityId: number | string,
    stats: Pick<PublicConversionStats, 'eventSignupCounts' | 'pubCrawlTicketCounts' | 'tripSignupCounts'>,
    existingCount?: number | null
): number | undefined {
    const idStr = String(activityId);
    if (idStr.startsWith('kroeg-')) {
        const pubCrawlId = Number(idStr.slice('kroeg-'.length));
        if (Number.isFinite(pubCrawlId)) {
            return getNumericRecordValue(stats.pubCrawlTicketCounts, pubCrawlId) ?? 0;
        }
    }

    if (idStr.startsWith('trip-')) {
        const tripId = Number(idStr.slice('trip-'.length));
        if (Number.isInteger(tripId) && tripId > 0) {
            return getNumericRecordValue(stats.tripSignupCounts, tripId) ?? 0;
        }
    }

    const numericId = Number(activityId);
    if (Number.isInteger(numericId) && numericId > 0) {
        const fromStats = getNumericRecordValue(stats.eventSignupCounts, numericId);
        if (fromStats !== undefined) {
            return fromStats;
        }
        return existingCount ?? 0;
    }

    return existingCount ?? undefined;
}
