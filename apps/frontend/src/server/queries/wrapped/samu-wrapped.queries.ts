import 'server-only';
import { db, schema } from '@salvemundi/db';
import { and, asc, eq, gte, inArray, lte, ne, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { type SamuWrappedStats, type WrappedPersona } from '@/lib/wrapped/samu-wrapped.types';
import { TEAM_GROUP_IDS } from '@/shared/lib/permissions-config';
import { haversineKm } from '@/shared/lib/utils/geolocation';
import {
    computeWrappedBadges,
    type WrappedLeaderSummary,
    type WrappedYearEvent
} from './samu-wrapped-badges.queries';
import {
    getOrComputeWrappedCache,
    getWrappedAggregateCacheKey,
    getWrappedUserCacheKey,
    WRAPPED_AGG_TTL_SECONDS,
    WRAPPED_USER_TTL_SECONDS
} from './samu-wrapped.cache';
import {
    BULK_MIGRATION_MIN_CLUSTER,
    BULK_MIGRATION_WINDOW_SECONDS,
    collectWrappedAttendanceDates,
    computeLongestSignupRun,
    computeMembershipDays,
    computeTopPercent,
    computeWrappedScore,
    getAlternateSalveMundiEmail,
    getDefaultWrappedYear,
    getYearWindow,
    isSignupTimeReliable,
    isWrappedCommittee,
    mergeActivityAttendance,
    SIGNUP_TIMES_RELIABLE_FROM,
    topOf,
    WRAPPED_SCORE_WEIGHTS,
    type WrappedScoreInput
} from './samu-wrapped.math';

export { computeMembershipDays, getDefaultWrappedYear, WRAPPED_SCORE_WEIGHTS };

export const SAMU_WRAPPED_FLAG = 'samu_wrapped';

// Fontys Rachelsmolen, Eindhoven — referentiepunt voor "verste sticker"
const HOME_LAT = 51.4511;
const HOME_LNG = 5.48;
const NEIGHBOURHOOD_KM = 1;

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

export interface WrappedYearAggregate {
    year: number;
    cohortUserIds: string[];
    yearEvents: WrappedYearEvent[];
    introPlanningDates: string[];
    bulkMigratedEventIds: number[];
    samu: SamuWrappedStats['samu'];
    /** Positieve scores (score > 0) uitsluitend voor leden uit het targetYear-cohort */
    cohortScores: Record<string, number>;
    signupCountLeaders: WrappedLeaderSummary;
    stickerCountLeaders: WrappedLeaderSummary;
    firstSignupLeaders: WrappedLeaderSummary;
    farthestStickerLeader: WrappedLeaderSummary;
    neighbourhoodStickerLeader: WrappedLeaderSummary;
    pioneerCitiesByUser: Record<string, number>;
    pioneerCountriesByUser: Record<string, number>;
}

const WRAPPED_FLAG_CACHE_KEY = 'wrapped:v2:flag:enabled';
const WRAPPED_FLAG_TTL_SECONDS = 60;

export async function isSamuWrappedEnabledInternal(): Promise<boolean> {
    return getOrComputeWrappedCache(WRAPPED_FLAG_CACHE_KEY, WRAPPED_FLAG_TTL_SECONDS, async () => {
        const rows = await db
            .select({ is_active: schema.feature_flags.is_active })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.name, SAMU_WRAPPED_FLAG))
            .limit(1);
        return rows[0]?.is_active ?? false;
    });
}

export async function wasUserMemberInYearInternal(userId: string, year: number): Promise<boolean> {
    const aggregate = await getWrappedYearAggregateInternal(year);
    return aggregate.cohortUserIds.includes(userId);
}

function toDateOnly(value: string | null | undefined): string | null {
    if (!value) return null;
    return value.slice(0, 10);
}

function pubCrawlInWindowCondition(startTs: ReturnType<typeof sql>, effectiveEndTs: ReturnType<typeof sql>) {
    return and(
        eq(schema.pub_crawl_signups.payment_status, 'paid'),
        sql`COALESCE((${schema.pub_crawl_events.date} AT TIME ZONE 'Europe/Amsterdam'), ${schema.pub_crawl_signups.created_at}) >= ${startTs}`,
        sql`COALESCE((${schema.pub_crawl_events.date} AT TIME ZONE 'Europe/Amsterdam'), ${schema.pub_crawl_signups.created_at}) < ${effectiveEndTs}`
    );
}

function buildLeaderSummary(entries: readonly { userId: string; value: number }[]): WrappedLeaderSummary {
    let max = 0;
    for (const entry of entries) {
        if (entry.value > max) max = entry.value;
    }
    if (max <= 0) return { max: 0, atMax: 0, topUserIds: [] };
    const topUserIds = entries.filter((e) => e.value === max).map((e) => e.userId);
    return { max, atMax: topUserIds.length, topUserIds };
}

function emailMatchesAny(column: AnyColumn, emails: readonly string[]): SQL {
    return sql`LOWER(${column}) IN (${sql.join(emails.map((e) => sql`${e}`), sql`, `)})`;
}

async function getUserWrappedEmailsInternal(sessionEmail: string): Promise<string[]> {
    const email = sessionEmail.trim().toLowerCase();
    const alternate = getAlternateSalveMundiEmail(email);
    if (!alternate) return [email];

    const conflict = await db
        .select({ id: schema.directus_users.id })
        .from(schema.directus_users)
        .where(sql`LOWER(${schema.directus_users.email}) = ${alternate}`)
        .limit(1);

    return conflict.length === 0 ? [email, alternate] : [email];
}

function getCohortCteSql(startDate: string, endDate: string, isCurrentYear: boolean) {
    const startTs = sql`(${startDate}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const endTs = sql`(${endDate}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    return sql`
        cohort AS (
            SELECT u.id, LOWER(u.email) AS email
            FROM directus_users u
            WHERE
                (
                    u.membership_status = 'active'
                    AND (
                        ${isCurrentYear}
                        OR (u.originele_betaaldatum IS NOT NULL AND u.originele_betaaldatum < ${endDate}::date)
                    )
                )
                OR (
                    u.membership_expiry IS NOT NULL
                    AND u.membership_expiry >= ${startDate}::date
                    AND COALESCE(u.originele_betaaldatum, (u.membership_expiry - INTERVAL '1 year')::date) < ${endDate}::date
                )
                OR EXISTS (
                    SELECT 1 FROM transactions t
                    WHERE t.payment_status = 'paid'
                      AND t.product_type IN ('membership', 'Inschrijving')
                      AND (t.environment IS NULL OR LOWER(t.environment) IN ('prod', 'production'))
                      AND (t.user_id = u.id OR (u.email IS NOT NULL AND LOWER(t.email) = LOWER(u.email)))
                      AND t.created_at < ${endTs}
                      AND (t.created_at + INTERVAL '1 year') >= ${startTs}
                )
                OR EXISTS (
                    SELECT 1 FROM membership_history mh
                    WHERE mh.user_id = u.id
                      AND (
                          (mh.new_status = 'active' AND mh.changed_at >= ${startDate}::timestamp AND mh.changed_at < ${endDate}::timestamp)
                          OR (mh.previous_status = 'active' AND mh.changed_at >= ${startDate}::timestamp AND mh.changed_at < ${endDate}::timestamp)
                      )
                )
                OR (
                    SELECT mh2.new_status
                    FROM membership_history mh2
                    WHERE mh2.user_id = u.id
                      AND mh2.changed_at < ${startDate}::timestamp
                    ORDER BY mh2.changed_at DESC
                    LIMIT 1
                ) = 'active'
        ),
        cohort_emails AS (
            SELECT c.id, c.email
            FROM cohort c
            WHERE c.email IS NOT NULL
            UNION ALL
            SELECT alias.id, alias.email
            FROM (
                SELECT
                    c.id,
                    CASE
                        WHEN c.email LIKE '%@lid.salvemundi.nl' THEN REPLACE(c.email, '@lid.salvemundi.nl', '@salvemundi.nl')
                        WHEN c.email LIKE '%@salvemundi.nl' THEN REPLACE(c.email, '@salvemundi.nl', '@lid.salvemundi.nl')
                    END AS email
                FROM cohort c
                WHERE c.email IS NOT NULL
            ) alias
            WHERE alias.email IS NOT NULL
              AND NOT EXISTS (
                  SELECT 1 FROM directus_users own WHERE LOWER(own.email) = alias.email
              )
        )
    `;
}

/**
 * Verenigingsbrede aggregaten voor targetYear (uitsluitend ledencohort, 0 gasten).
 * Gecachet in Redis (15 min TTL) met singleflight-deduplicatie.
 */
export async function getWrappedYearAggregateInternal(year: number): Promise<WrappedYearAggregate> {
    return getOrComputeWrappedCache(
        getWrappedAggregateCacheKey(year),
        WRAPPED_AGG_TTL_SECONDS,
        () => computeWrappedYearAggregate(year)
    );
}

async function computeWrappedYearAggregate(year: number): Promise<WrappedYearAggregate> {
    const win = getYearWindow(year);
    const startTs = sql`(${win.startDate}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const endTs = sql`(${win.endDate}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const effectiveEndTs = sql`(${win.effectiveEndExclusive}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const cohortCte = getCohortCteSql(win.startDate, win.endDate, win.isCurrentYear);

    const [
        cohortRows,
        rawYearEvents,
        introPlanningRows,
        samuSignups,
        samuStickers,
        samuTrips,
        samuBorrelbar,
        samuIntroMembers,
        cohortScoreParts,
        bulkMigratedRows,
        stickerPositions,
        pioneerRows
    ] = await Promise.all([
        db.execute<{ id: string }>(sql`WITH ${cohortCte} SELECT id::text AS id FROM cohort`),

        db.select({
            id: schema.events.id,
            name: schema.events.name,
            committee: schema.committees.name,
            committeeVisible: schema.committees.is_visible,
            committeeAzureGroupId: schema.committees.azure_group_id
        })
            .from(schema.events)
            .leftJoin(schema.committees, eq(schema.events.committee_id, schema.committees.id))
            .where(and(
                eq(schema.events.status, 'published'),
                gte(schema.events.event_date, win.startDate),
                lte(schema.events.event_date, win.effectiveEndDate)
            ))
            .orderBy(asc(schema.events.event_date), asc(schema.events.event_time), asc(schema.events.id)),

        db.selectDistinct({ date: schema.intro_planning.date })
            .from(schema.intro_planning)
            .where(and(
                sql`COALESCE(${schema.intro_planning.status}, 'published') = 'published'`,
                gte(schema.intro_planning.date, win.startDate),
                lte(schema.intro_planning.date, win.effectiveEndDate)
            ))
            .orderBy(asc(schema.intro_planning.date)),

        db.execute<{ signups: number; participants: number }>(sql`
            WITH ${cohortCte},
            dedup AS (
                SELECT DISTINCT
                    COALESCE(s.directus_relations::text, c_em.id::text, LOWER(s.participant_email)) AS who,
                    s.event_id
                FROM event_signups s
                JOIN events e ON e.id = s.event_id
                LEFT JOIN cohort_emails c_em ON c_em.email = LOWER(s.participant_email)
                WHERE s.payment_status = 'paid'
                  AND e.status = 'published'
                  AND e.event_date >= ${win.startDate}::date
                  AND e.event_date <= ${win.effectiveEndDate}::date
            )
            SELECT
                COUNT(*)::int AS signups,
                COUNT(DISTINCT who)::int AS participants
            FROM dedup
            WHERE who IS NOT NULL
        `),

        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.Stickers)
            .where(and(
                eq(schema.Stickers.status, 'published'),
                sql`${schema.Stickers.date_created} >= ${startTs}`,
                sql`${schema.Stickers.date_created} < ${effectiveEndTs}`
            )),

        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.trips)
            .where(and(
                eq(schema.trips.status, 'published'),
                gte(schema.trips.start_date, win.startDate),
                lte(schema.trips.start_date, win.effectiveEndDate)
            )),

        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.borrelbar_claims)
            .where(and(
                sql`${schema.borrelbar_claims.claimed_at} >= ${startTs}`,
                sql`${schema.borrelbar_claims.claimed_at} < ${effectiveEndTs}`
            )),

        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.intro_group_members)
            .where(and(
                sql`${schema.intro_group_members.created_at} >= ${startTs}`,
                sql`${schema.intro_group_members.created_at} < ${effectiveEndTs}`
            )),

        // Alle score-componenten per lid in het targetYear-cohort (0 gasten)
        db.execute<{
            user_id: string;
            activities: number;
            pub_crawls: number;
            trips: number;
            stickers: number;
            merch_items: number;
            committees: number;
            committee_leaders: number;
            borrelbar_claimed: boolean;
            intro_participated: boolean;
            intro_leader: boolean;
        }>(sql`
            WITH ${cohortCte},
            ev_raw AS (
                SELECT c.id AS user_id, s.event_id
                FROM event_signups s
                JOIN events e ON e.id = s.event_id
                LEFT JOIN cohort_emails ce ON s.directus_relations IS NULL AND ce.email = LOWER(s.participant_email)
                JOIN cohort c ON c.id = COALESCE(s.directus_relations, ce.id)
                WHERE s.payment_status = 'paid'
                  AND e.status = 'published'
                  AND e.event_date >= ${win.startDate}::date
                  AND e.event_date <= ${win.effectiveEndDate}::date
                UNION
                SELECT c.id AS user_id, cr.event_id
                FROM camera_requests cr
                JOIN events e ON e.id = cr.event_id
                JOIN cohort c ON c.id = cr.assigned_photographer_user_id
                WHERE cr.status = 'approved'
                  AND cr.event_id IS NOT NULL
                  AND e.status = 'published'
                  AND e.event_date >= ${win.startDate}::date
                  AND e.event_date <= ${win.effectiveEndDate}::date
            ),
            ev AS (
                SELECT user_id, COUNT(DISTINCT event_id)::int AS cnt
                FROM ev_raw
                GROUP BY user_id
            ),
            pc AS (
                SELECT c.id AS user_id, COUNT(DISTINCT ps.pub_crawl_event_id)::int AS cnt
                FROM pub_crawl_signups ps
                JOIN pub_crawl_events pe ON pe.id = ps.pub_crawl_event_id
                LEFT JOIN cohort_emails ce ON ps.directus_relations IS NULL AND ce.email = LOWER(ps.email)
                JOIN cohort c ON c.id = COALESCE(ps.directus_relations, ce.id)
                WHERE ps.payment_status = 'paid'
                  AND COALESCE((pe.date AT TIME ZONE 'Europe/Amsterdam'), ps.created_at) >= ${startTs}
                  AND COALESCE((pe.date AT TIME ZONE 'Europe/Amsterdam'), ps.created_at) < ${effectiveEndTs}
                GROUP BY c.id
            ),
            tr AS (
                SELECT c.id AS user_id, COUNT(DISTINCT ts.trip_id)::int AS cnt
                FROM trip_signups ts
                JOIN trips t ON t.id = ts.trip_id
                LEFT JOIN cohort_emails ce ON ts.directus_relations IS NULL AND ce.email = LOWER(ts.email)
                JOIN cohort c ON c.id = COALESCE(ts.directus_relations, ce.id)
                WHERE t.status = 'published'
                  AND ts.status NOT IN ('cancelled', 'waitlist')
                  AND (ts.deposit_paid = true OR ts.full_payment_paid = true)
                  AND t.start_date >= ${win.startDate}::date
                  AND t.start_date <= ${win.effectiveEndDate}::date
                GROUP BY c.id
            ),
            st AS (
                SELECT st.user_created AS user_id, COUNT(*)::int AS cnt
                FROM "Stickers" st
                JOIN cohort c ON c.id = st.user_created
                WHERE st.status = 'published'
                  AND st.date_created >= ${startTs}
                  AND st.date_created < ${effectiveEndTs}
                GROUP BY st.user_created
            ),
            wm AS (
                SELECT c.id AS user_id, COALESCE(SUM(wl.quantity), 0)::int AS cnt
                FROM webshop_preorders wp
                JOIN webshop_preorder_lines wl ON wl.preorder_id = wp.id
                LEFT JOIN cohort_emails ce ON wp.user_id IS NULL AND ce.email = LOWER(wp.email)
                JOIN cohort c ON c.id = COALESCE(wp.user_id, ce.id)
                WHERE wp.deposit_paid = true
                  AND COALESCE(wp.status, '') <> 'cancelled'
                  AND wp.created_at >= ${startTs}
                  AND wp.created_at < ${effectiveEndTs}
                GROUP BY c.id
            ),
            cm AS (
                SELECT
                    cm.user_id,
                    COUNT(DISTINCT cm.committee_id)::int AS cnt,
                    COUNT(DISTINCT cm.committee_id) FILTER (WHERE cm.is_leader)::int AS leader_cnt
                FROM committee_members cm
                JOIN committees co ON co.id = cm.committee_id
                JOIN cohort c ON c.id = cm.user_id
                WHERE ${win.isCurrentYear}
                  AND co.is_visible = true
                  AND (co.azure_group_id IS NULL OR co.azure_group_id NOT IN (${sql.join(TEAM_GROUP_IDS.map((id) => sql`${id}`), sql`, `)}))
                GROUP BY cm.user_id
            ),
            bb AS (
                SELECT bc.user_id, true AS claimed
                FROM borrelbar_claims bc
                JOIN cohort c ON c.id = bc.user_id
                WHERE bc.claimed_at >= ${startTs}
                  AND bc.claimed_at < ${effectiveEndTs}
                GROUP BY bc.user_id
            ),
            il AS (
                SELECT user_id, true AS is_leader
                FROM (
                    SELECT igl.user_id
                    FROM intro_group_leaders igl
                    JOIN cohort c ON c.id = igl.user_id
                    WHERE igl.created_at >= ${startTs} AND igl.created_at < ${endTs}
                    UNION
                    SELECT ips.user_id
                    FROM intro_parent_signups ips
                    JOIN cohort c ON c.id = ips.user_id
                    WHERE ips.approved = true
                      AND (ips.created_at AT TIME ZONE 'UTC') >= ${startTs}
                      AND (ips.created_at AT TIME ZONE 'UTC') < ${endTs}
                ) leaders
            ),
            ip AS (
                SELECT DISTINCT ce.id AS user_id, true AS participated
                FROM intro_signups isg
                JOIN cohort_emails ce ON ce.email = LOWER(isg.email)
                WHERE COALESCE(isg.status, '') <> 'cancelled'
                  AND (isg.created_at AT TIME ZONE 'UTC') >= ${startTs}
                  AND (isg.created_at AT TIME ZONE 'UTC') < ${endTs}
            )
            SELECT
                c.id::text AS user_id,
                COALESCE(ev.cnt, 0)::int AS activities,
                COALESCE(pc.cnt, 0)::int AS pub_crawls,
                COALESCE(tr.cnt, 0)::int AS trips,
                COALESCE(st.cnt, 0)::int AS stickers,
                COALESCE(wm.cnt, 0)::int AS merch_items,
                COALESCE(cm.cnt, 0)::int AS committees,
                COALESCE(cm.leader_cnt, 0)::int AS committee_leaders,
                COALESCE(bb.claimed, false) AS borrelbar_claimed,
                COALESCE(ip.participated, false) AS intro_participated,
                COALESCE(il.is_leader, false) AS intro_leader
            FROM cohort c
            LEFT JOIN ev ON ev.user_id = c.id
            LEFT JOIN pc ON pc.user_id = c.id
            LEFT JOIN tr ON tr.user_id = c.id
            LEFT JOIN st ON st.user_id = c.id
            LEFT JOIN wm ON wm.user_id = c.id
            LEFT JOIN cm ON cm.user_id = c.id
            LEFT JOIN bb ON bb.user_id = c.id
            LEFT JOIN il ON il.user_id = c.id
            LEFT JOIN ip ON ip.user_id = c.id
        `),

        // Bulkmigratie-clusters detecteren (>= 3 signups binnen 10s na publish_date)
        db.execute<{ event_id: number }>(sql`
            SELECT s.event_id::int AS event_id
            FROM event_signups s
            JOIN events e ON e.id = s.event_id
            WHERE s.payment_status = 'paid'
              AND e.status = 'published'
              AND e.publish_date IS NOT NULL
              AND e.event_date >= ${win.startDate}::date
              AND e.event_date <= ${win.effectiveEndDate}::date
              AND EXTRACT(EPOCH FROM (s.created_at - (e.publish_date AT TIME ZONE 'UTC'))) BETWEEN 0 AND ${BULK_MIGRATION_WINDOW_SECONDS}
            GROUP BY s.event_id
            HAVING COUNT(*) >= ${BULK_MIGRATION_MIN_CLUSTER}
        `),

        // Gepubliceerde jaar-stickers van cohort-leden voor Verste Sticker & Buurtbaas
        db.execute<{ user_id: string; lat: number; lng: number }>(sql`
            WITH ${cohortCte}
            SELECT st.user_created::text AS user_id, st.latitude::float8 AS lat, st.longitude::float8 AS lng
            FROM "Stickers" st
            JOIN cohort c ON c.id = st.user_created
            WHERE st.status = 'published'
              AND st.date_created >= ${startTs}
              AND st.date_created < ${effectiveEndTs}
              AND st.latitude IS NOT NULL
              AND st.longitude IS NOT NULL
        `),

        // Eén enkele query voor zowel steden- als landen-pioniers (gepubliceerde stickers, cohort-leden)
        db.execute<{ kind: 'city' | 'country'; user_id: string; cnt: number }>(sql`
            WITH ${cohortCte},
            first_city AS (
                SELECT DISTINCT ON (LOWER(TRIM(st.city)))
                    st.user_created AS user_id,
                    st.date_created
                FROM "Stickers" st
                WHERE st.status = 'published'
                  AND st.city IS NOT NULL
                  AND TRIM(st.city) <> ''
                  AND st.date_created IS NOT NULL
                ORDER BY LOWER(TRIM(st.city)), st.date_created ASC, st.id ASC
            ),
            first_country AS (
                SELECT DISTINCT ON (LOWER(TRIM(st.country)))
                    st.user_created AS user_id,
                    st.date_created
                FROM "Stickers" st
                WHERE st.status = 'published'
                  AND st.country IS NOT NULL
                  AND TRIM(st.country) <> ''
                  AND st.date_created IS NOT NULL
                ORDER BY LOWER(TRIM(st.country)), st.date_created ASC, st.id ASC
            )
            SELECT 'city'::text AS kind, fc.user_id::text AS user_id, COUNT(*)::int AS cnt
            FROM first_city fc
            JOIN cohort c ON c.id = fc.user_id
            WHERE fc.date_created >= ${startTs} AND fc.date_created < ${effectiveEndTs}
            GROUP BY fc.user_id
            UNION ALL
            SELECT 'country'::text AS kind, fco.user_id::text AS user_id, COUNT(*)::int AS cnt
            FROM first_country fco
            JOIN cohort c ON c.id = fco.user_id
            WHERE fco.date_created >= ${startTs} AND fco.date_created < ${effectiveEndTs}
            GROUP BY fco.user_id
        `)
    ]);

    const yearEvents: WrappedYearEvent[] = rawYearEvents.map((ev) => ({
        id: ev.id,
        name: ev.name,
        committee: ev.committee && isWrappedCommittee({
            is_visible: ev.committeeVisible,
            azure_group_id: ev.committeeAzureGroupId
        }) ? ev.committee : null
    }));

    const bulkMigratedEventIds = bulkMigratedRows.map((r) => Number(r.event_id));

    // Snelle Jelle: eerste aanmelder per gepubliceerd, niet-gemigreerd event met echte publish_date (cohort-only, directus_relations + e-mailalias)
    const firstSignupRows = await db.execute<{ user_id: string; cnt: number }>(sql`
        WITH ${cohortCte},
        firsts AS (
            SELECT DISTINCT ON (s.event_id)
                COALESCE(c_id.id, c_em.id) AS user_id
            FROM event_signups s
            JOIN events e ON e.id = s.event_id
            LEFT JOIN cohort c_id ON c_id.id = s.directus_relations
            LEFT JOIN cohort_emails c_em ON s.directus_relations IS NULL AND c_em.email = LOWER(s.participant_email)
            WHERE s.payment_status = 'paid'
              AND e.status = 'published'
              AND e.publish_date IS NOT NULL
              AND s.created_at >= ${SIGNUP_TIMES_RELIABLE_FROM}::timestamptz
              AND e.event_date >= ${win.startDate}::date
              AND e.event_date <= ${win.effectiveEndDate}::date
              AND s.created_at >= (e.publish_date AT TIME ZONE 'UTC')
              ${bulkMigratedEventIds.length > 0 ? sql`AND e.id NOT IN (${sql.join(bulkMigratedEventIds.map((id) => sql`${id}`), sql`, `)})` : sql``}
            ORDER BY s.event_id, s.created_at ASC, s.id ASC
        )
        SELECT user_id::text AS user_id, COUNT(*)::int AS cnt
        FROM firsts
        WHERE user_id IS NOT NULL
        GROUP BY user_id
    `);

    const cohortScores: Record<string, number> = {};
    const activityEntries: { userId: string; value: number }[] = [];
    const stickerEntries: { userId: string; value: number }[] = [];

    for (const row of cohortScoreParts) {
        const input: WrappedScoreInput = {
            activities: Number(row.activities),
            pubCrawls: Number(row.pub_crawls),
            trips: Number(row.trips),
            stickers: Number(row.stickers),
            merchItems: Number(row.merch_items),
            committees: Number(row.committees),
            committeeLeaders: Number(row.committee_leaders),
            borrelbarClaimed: Boolean(row.borrelbar_claimed),
            introParticipated: Boolean(row.intro_participated),
            introLeader: Boolean(row.intro_leader)
        };
        const score = computeWrappedScore(input);
        if (score > 0) cohortScores[row.user_id] = score;
        if (input.activities > 0) activityEntries.push({ userId: row.user_id, value: input.activities });
        if (input.stickers > 0) stickerEntries.push({ userId: row.user_id, value: input.stickers });
    }

    // Verste sticker (> 1 km) & Buurtbaas (<= 1 km) binnen cohort
    const maxKmByUser = new Map<string, number>();
    const nearCountByUser = new Map<string, number>();
    for (const s of stickerPositions) {
        const km = haversineKm(HOME_LAT, HOME_LNG, Number(s.lat), Number(s.lng));
        if (km > NEIGHBOURHOOD_KM) {
            const prev = maxKmByUser.get(s.user_id) ?? 0;
            if (km > prev) maxKmByUser.set(s.user_id, km);
        }
        if (km <= NEIGHBOURHOOD_KM) {
            nearCountByUser.set(s.user_id, (nearCountByUser.get(s.user_id) ?? 0) + 1);
        }
    }

    const farthestStickerLeader = buildLeaderSummary(
        [...maxKmByUser.entries()].map(([userId, value]) => ({ userId, value }))
    );
    const neighbourhoodStickerLeader = buildLeaderSummary(
        [...nearCountByUser.entries()].map(([userId, value]) => ({ userId, value }))
    );

    const pioneerCitiesByUser: Record<string, number> = {};
    const pioneerCountriesByUser: Record<string, number> = {};
    for (const p of pioneerRows) {
        if (p.kind === 'city') pioneerCitiesByUser[p.user_id] = Number(p.cnt);
        else pioneerCountriesByUser[p.user_id] = Number(p.cnt);
    }

    return {
        year,
        cohortUserIds: cohortRows.map((r) => r.id),
        yearEvents,
        introPlanningDates: introPlanningRows.map((r) => r.date),
        bulkMigratedEventIds,
        samu: {
            events: yearEvents.length,
            signups: Number(samuSignups.at(0)?.signups ?? 0),
            participants: Number(samuSignups.at(0)?.participants ?? 0),
            stickers: samuStickers[0]?.c ?? 0,
            trips: samuTrips[0]?.c ?? 0,
            borrelbarClaims: samuBorrelbar[0]?.c ?? 0,
            introParticipants: samuIntroMembers[0]?.c ?? 0
        },
        cohortScores,
        signupCountLeaders: buildLeaderSummary(activityEntries),
        stickerCountLeaders: buildLeaderSummary(stickerEntries),
        firstSignupLeaders: buildLeaderSummary(
            firstSignupRows.map((r) => ({ userId: r.user_id, value: Number(r.cnt) }))
        ),
        farthestStickerLeader,
        neighbourhoodStickerLeader,
        pioneerCitiesByUser,
        pioneerCountriesByUser
    };
}

export interface WrappedUserInput {
    id: string;
    email: string;
    firstName: string;
}

export async function getSamuWrappedStatsInternal(user: WrappedUserInput, year: number): Promise<SamuWrappedStats> {
    return getOrComputeWrappedCache(
        getWrappedUserCacheKey(year, user.id),
        WRAPPED_USER_TTL_SECONDS,
        () => computeSamuWrappedStatsForUser(user, year)
    );
}

async function computeSamuWrappedStatsForUser(user: WrappedUserInput, year: number): Promise<SamuWrappedStats> {
    const win = getYearWindow(year);
    const startTs = sql`(${win.startDate}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const endTs = sql`(${win.endDate}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const effectiveEndTs = sql`(${win.effectiveEndExclusive}::timestamp AT TIME ZONE 'Europe/Amsterdam')`;
    const emails = await getUserWrappedEmailsInternal(user.email);

    const [
        aggregate,
        rawEventRows,
        photographerRows,
        pubCrawlRows,
        stickerRows,
        stickerAllTime,
        rawTripRows,
        merchRows,
        committeeRows,
        boardMemberRows,
        borrelbarRows,
        introLeaderRows,
        introParentRows,
        introSignupRows,
        spentRows,
        userRows,
        membershipPayments,
        membershipHistory
    ] = await Promise.all([
        getWrappedYearAggregateInternal(year),

        db.select({
            eventId: schema.events.id,
            name: schema.events.name,
            date: schema.events.event_date,
            endDate: schema.events.event_date_end,
            createdAt: schema.event_signups.created_at,
            signupHour: sql<number | null>`EXTRACT(HOUR FROM ${schema.event_signups.created_at} AT TIME ZONE 'Europe/Amsterdam')::int`,
            minutesAfterPublish: sql<number | null>`CASE WHEN ${schema.events.publish_date} IS NULL THEN NULL ELSE (EXTRACT(EPOCH FROM (${schema.event_signups.created_at} - (${schema.events.publish_date} AT TIME ZONE 'UTC'))) / 60)::float8 END`,
            minutesBeforeDeadline: sql<number | null>`CASE WHEN ${schema.events.registration_deadline} IS NOT NULL THEN (EXTRACT(EPOCH FROM (${schema.events.registration_deadline} - ${schema.event_signups.created_at})) / 60)::float8 WHEN ${schema.events.event_time} IS NOT NULL THEN (EXTRACT(EPOCH FROM (((${schema.events.event_date} + ${schema.events.event_time}) AT TIME ZONE 'Europe/Amsterdam') - ${schema.event_signups.created_at})) / 60)::float8 ELSE NULL END`,
            location: schema.events.location,
            checkedIn: schema.event_signups.checked_in,
            committee: schema.committees.name,
            committeeVisible: schema.committees.is_visible,
            committeeAzureGroupId: schema.committees.azure_group_id
        })
            .from(schema.event_signups)
            .innerJoin(schema.events, eq(schema.event_signups.event_id, schema.events.id))
            .leftJoin(schema.committees, eq(schema.events.committee_id, schema.committees.id))
            .where(and(
                or(
                    eq(schema.event_signups.directus_relations, user.id),
                    emailMatchesAny(schema.event_signups.participant_email, emails)
                ),
                eq(schema.event_signups.payment_status, 'paid'),
                eq(schema.events.status, 'published'),
                gte(schema.events.event_date, win.startDate),
                lte(schema.events.event_date, win.effectiveEndDate)
            ))
            .orderBy(asc(schema.events.event_date), asc(schema.event_signups.created_at)),

        db.select({
            eventId: schema.camera_requests.event_id,
            name: schema.events.name,
            date: schema.events.event_date,
            endDate: schema.events.event_date_end,
            committee: schema.committees.name,
            committeeVisible: schema.committees.is_visible,
            committeeAzureGroupId: schema.committees.azure_group_id,
            status: schema.camera_requests.status,
            assignedPhotographerUserId: schema.camera_requests.assigned_photographer_user_id
        })
            .from(schema.camera_requests)
            .innerJoin(schema.events, eq(schema.camera_requests.event_id, schema.events.id))
            .leftJoin(schema.committees, eq(schema.events.committee_id, schema.committees.id))
            .where(and(
                eq(schema.camera_requests.status, 'approved'),
                eq(schema.camera_requests.assigned_photographer_user_id, user.id),
                eq(schema.events.status, 'published'),
                gte(schema.events.event_date, win.startDate),
                lte(schema.events.event_date, win.effectiveEndDate)
            )),

        db.select({
            eventId: schema.pub_crawl_signups.pub_crawl_event_id,
            tickets: schema.pub_crawl_signups.amount_tickets,
            date: sql<string | null>`COALESCE((${schema.pub_crawl_events.date} AT TIME ZONE 'Europe/Amsterdam')::date::text, (${schema.pub_crawl_signups.created_at} AT TIME ZONE 'Europe/Amsterdam')::date::text)`
        })
            .from(schema.pub_crawl_signups)
            .innerJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
            .where(and(
                or(
                    eq(schema.pub_crawl_signups.directus_relations, user.id),
                    emailMatchesAny(schema.pub_crawl_signups.email, emails)
                ),
                pubCrawlInWindowCondition(startTs, effectiveEndTs)
            )),

        db.select({
            locationName: schema.Stickers.location_name,
            city: schema.Stickers.city,
            country: schema.Stickers.country,
            lat: schema.Stickers.latitude,
            lng: schema.Stickers.longitude,
            hour: sql<number | null>`EXTRACT(HOUR FROM ${schema.Stickers.date_created} AT TIME ZONE 'Europe/Amsterdam')::int`
        })
            .from(schema.Stickers)
            .where(and(
                eq(schema.Stickers.user_created, user.id),
                eq(schema.Stickers.status, 'published'),
                sql`${schema.Stickers.date_created} >= ${startTs}`,
                sql`${schema.Stickers.date_created} < ${effectiveEndTs}`
            )),

        db.select({ value: sql<number>`COUNT(*)::int` })
            .from(schema.Stickers)
            .where(and(
                eq(schema.Stickers.user_created, user.id),
                eq(schema.Stickers.status, 'published'),
                sql`${schema.Stickers.date_created} < ${effectiveEndTs}`
            )),

        db.select({
            tripId: schema.trips.id,
            name: schema.trips.name,
            startDate: schema.trips.start_date,
            endDate: schema.trips.end_date,
            minutesToDeposit: sql<number | null>`CASE WHEN ${schema.trip_signups.deposit_paid_at} IS NULL THEN NULL ELSE (EXTRACT(EPOCH FROM ((${schema.trip_signups.deposit_paid_at} AT TIME ZONE 'UTC') - ${schema.trip_signups.created_at})) / 60)::float8 END`
        })
            .from(schema.trip_signups)
            .innerJoin(schema.trips, eq(schema.trip_signups.trip_id, schema.trips.id))
            .where(and(
                or(
                    eq(schema.trip_signups.directus_relations, user.id),
                    emailMatchesAny(schema.trip_signups.email, emails)
                ),
                eq(schema.trips.status, 'published'),
                ne(schema.trip_signups.status, 'cancelled'),
                ne(schema.trip_signups.status, 'waitlist'),
                or(
                    eq(schema.trip_signups.deposit_paid, true),
                    eq(schema.trip_signups.full_payment_paid, true)
                ),
                gte(schema.trips.start_date, win.startDate),
                lte(schema.trips.start_date, win.effectiveEndDate)
            )),

        db.select({ items: sql<number>`COALESCE(SUM(${schema.webshop_preorder_lines.quantity}), 0)::int` })
            .from(schema.webshop_preorders)
            .innerJoin(schema.webshop_preorder_lines, eq(schema.webshop_preorder_lines.preorder_id, schema.webshop_preorders.id))
            .where(and(
                or(
                    eq(schema.webshop_preorders.user_id, user.id),
                    emailMatchesAny(schema.webshop_preorders.email, emails)
                ),
                eq(schema.webshop_preorders.deposit_paid, true),
                sql`COALESCE(${schema.webshop_preorders.status}, '') <> 'cancelled'`,
                sql`${schema.webshop_preorders.created_at} >= ${startTs}`,
                sql`${schema.webshop_preorders.created_at} < ${effectiveEndTs}`
            )),

        win.isCurrentYear
            ? db.select({
                committeeId: schema.committees.id,
                name: schema.committees.name,
                azureGroupId: schema.committees.azure_group_id,
                isVisible: schema.committees.is_visible,
                isLeader: schema.committee_members.is_leader
            })
                .from(schema.committee_members)
                .innerJoin(schema.committees, eq(schema.committee_members.committee_id, schema.committees.id))
                .where(eq(schema.committee_members.user_id, user.id))
            : Promise.resolve([]),

        db.select({ boardYear: schema.Board.year })
            .from(schema.Board_Members)
            .innerJoin(schema.Board, eq(schema.Board_Members.board_id, schema.Board.id))
            .where(eq(schema.Board_Members.user_id, user.id)),

        db.select({ id: schema.borrelbar_claims.id })
            .from(schema.borrelbar_claims)
            .where(and(
                eq(schema.borrelbar_claims.user_id, user.id),
                sql`${schema.borrelbar_claims.claimed_at} >= ${startTs}`,
                sql`${schema.borrelbar_claims.claimed_at} < ${effectiveEndTs}`
            ))
            .limit(1),

        db.select({ groupName: schema.intro_groups.name })
            .from(schema.intro_group_leaders)
            .innerJoin(schema.intro_groups, eq(schema.intro_group_leaders.intro_group_id, schema.intro_groups.id))
            .where(and(
                eq(schema.intro_group_leaders.user_id, user.id),
                sql`${schema.intro_group_leaders.created_at} >= ${startTs}`,
                sql`${schema.intro_group_leaders.created_at} < ${endTs}`
            ))
            .limit(1),

        db.select({ id: schema.intro_parent_signups.id })
            .from(schema.intro_parent_signups)
            .where(and(
                eq(schema.intro_parent_signups.user_id, user.id),
                eq(schema.intro_parent_signups.approved, true),
                sql`(${schema.intro_parent_signups.created_at} AT TIME ZONE 'UTC') >= ${startTs}`,
                sql`(${schema.intro_parent_signups.created_at} AT TIME ZONE 'UTC') < ${endTs}`
            ))
            .limit(1),

        db.select({ id: schema.intro_signups.id })
            .from(schema.intro_signups)
            .where(and(
                emailMatchesAny(schema.intro_signups.email, emails),
                sql`COALESCE(${schema.intro_signups.status}, '') <> 'cancelled'`,
                sql`(${schema.intro_signups.created_at} AT TIME ZONE 'UTC') >= ${startTs}`,
                sql`(${schema.intro_signups.created_at} AT TIME ZONE 'UTC') < ${endTs}`
            ))
            .limit(1),

        db.execute<{ total: number }>(sql`
            SELECT COALESCE(SUM(t.amount), 0)::float AS total
            FROM transactions t
            LEFT JOIN event_signups es ON es.id = t.registration
            LEFT JOIN events e ON e.id = es.event_id
            LEFT JOIN pub_crawl_signups pcs ON pcs.id = t.pub_crawl_signup
            LEFT JOIN trip_signups ts ON ts.id = t.trip_signup
            LEFT JOIN trips tr ON tr.id = ts.trip_id
            LEFT JOIN webshop_preorders wp ON wp.id = t.webshop_preorder
            WHERE (t.user_id = ${user.id} OR LOWER(t.email) IN (${sql.join(emails.map((e) => sql`${e}`), sql`, `)}))
              AND t.payment_status = 'paid'
              AND t.product_type NOT IN ('membership', 'Inschrijving')
              AND (t.environment IS NULL OR LOWER(t.environment) IN ('prod', 'production'))
              AND t.created_at >= ${startTs}
              AND t.created_at < ${effectiveEndTs}
              AND (
                  (es.id IS NOT NULL AND es.payment_status = 'paid' AND e.status = 'published')
                  OR (pcs.id IS NOT NULL AND pcs.payment_status = 'paid')
                  OR (ts.id IS NOT NULL AND ts.status NOT IN ('cancelled', 'waitlist') AND tr.status = 'published')
                  OR (wp.id IS NOT NULL AND wp.deposit_paid = true AND COALESCE(wp.status, '') <> 'cancelled')
              )
        `),

        db.select({
            lastPayment: schema.directus_users.originele_betaaldatum,
            expiry: schema.directus_users.membership_expiry,
            firstName: schema.directus_users.first_name
        })
            .from(schema.directus_users)
            .where(eq(schema.directus_users.id, user.id))
            .limit(1),

        db.select({ paidAt: sql<string>`(${schema.transactions.created_at} AT TIME ZONE 'Europe/Amsterdam')::date::text` })
            .from(schema.transactions)
            .where(and(
                or(
                    eq(schema.transactions.user_id, user.id),
                    emailMatchesAny(schema.transactions.email, emails)
                ),
                inArray(schema.transactions.product_type, ['membership', 'Inschrijving']),
                eq(schema.transactions.payment_status, 'paid'),
                sql`(${schema.transactions.environment} IS NULL OR LOWER(${schema.transactions.environment}) IN ('prod', 'production'))`
            ))
            .orderBy(schema.transactions.created_at),

        db.select({
            at: sql<string>`${schema.membership_history.changed_at}::date::text`,
            status: schema.membership_history.new_status
        })
            .from(schema.membership_history)
            .where(eq(schema.membership_history.user_id, user.id))
            .orderBy(schema.membership_history.changed_at)
    ]);

    // ── Activiteiten (ontdubbeld per event_id, incl. goedgekeurde fotograaf-inzet) ──
    const bulkMigratedSet = new Set(aggregate.bulkMigratedEventIds);
    const { events: sortedEvents, photographerCount } = mergeActivityAttendance(
        user.id,
        rawEventRows.map((r) => {
            const timeReliable = isSignupTimeReliable(r.createdAt);
            return {
                eventId: r.eventId,
                name: r.name,
                date: r.date,
                endDate: r.endDate,
                signupHour: timeReliable ? r.signupHour : null,
                minutesAfterPublish: timeReliable ? r.minutesAfterPublish : null,
                minutesBeforeDeadline: timeReliable ? r.minutesBeforeDeadline : null,
                checkedIn: Boolean(r.checkedIn),
                committee: r.committee && isWrappedCommittee({
                    is_visible: r.committeeVisible,
                    azure_group_id: r.committeeAzureGroupId
                }) ? r.committee : null
            };
        }),
        photographerRows.map((r) => ({
            eventId: r.eventId,
            name: r.name,
            date: r.date,
            endDate: r.endDate,
            committee: r.committee && isWrappedCommittee({
                is_visible: r.committeeVisible,
                azure_group_id: r.committeeAzureGroupId
            }) ? r.committee : null,
            status: r.status,
            assignedPhotographerUserId: r.assignedPhotographerUserId
        }))
    );

    const monthNames = sortedEvents.map((e) => MONTHS[Number(e.date.slice(5, 7)) - 1] ?? '');
    const weekdayNames = sortedEvents.map((e) => {
        const [y, m, d] = e.date.slice(0, 10).split('-').map(Number);
        return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
    });
    const committeeNames = sortedEvents.map((e) => e.committee).filter((c): c is string => !!c);
    const myEventIds = new Set(sortedEvents.map((e) => e.eventId));

    const longestSignupRun = computeLongestSignupRun(myEventIds, aggregate.yearEvents);

    let fastestSignup: SamuWrappedStats['activities']['fastestSignup'] = null;
    for (const e of sortedEvents) {
        if (bulkMigratedSet.has(e.eventId)) continue;
        if (e.minutesAfterPublish === null || e.minutesAfterPublish < 0) continue;
        const seconds = Math.round(e.minutesAfterPublish * 60);
        if (!fastestSignup || seconds < fastestSignup.seconds) fastestSignup = { name: e.name, seconds };
    }

    // ── Kroegentochten (ontdubbeld per pub_crawl_event_id) ──────────
    const distinctPubCrawlIds = new Set(pubCrawlRows.map((r) => r.eventId).filter((id): id is number => id !== null));
    const totalPubCrawlTickets = pubCrawlRows.reduce((sum, r) => sum + Math.max(1, r.tickets ?? 1), 0);

    // ── Reizen (ontdubbeld per trip_id) ─────────────────────────────
    const dedupTrips = new Map<number, (typeof rawTripRows)[number]>();
    for (const t of rawTripRows) {
        if (!dedupTrips.has(t.tripId)) dedupTrips.set(t.tripId, t);
    }
    const tripRows = [...dedupTrips.values()];

    // ── Stickers ────────────────────────────────────────────────────
    let farthest: SamuWrappedStats['stickers']['farthest'] = null;
    for (const s of stickerRows) {
        if (s.lat === null || s.lng === null) continue;
        const km = haversineKm(HOME_LAT, HOME_LNG, s.lat, s.lng);
        if (!farthest || km > farthest.distanceKm) {
            farthest = {
                place: s.city || s.locationName || s.country || 'Onbekende plek',
                distanceKm: Math.round(km)
            };
        }
    }
    const cities = new Set(stickerRows.map((s) => s.city?.trim().toLowerCase()).filter(Boolean));
    const countries = new Set(stickerRows.map((s) => s.country?.trim().toLowerCase()).filter(Boolean));

    // ── Commissies (ontdubbeld per committeeId, teams uitgesloten) ──
    const uniqueCommitteeMap = new Map<number, (typeof committeeRows)[number]>();
    for (const c of committeeRows) {
        if (!isWrappedCommittee({ is_visible: c.isVisible, azure_group_id: c.azureGroupId })) continue;
        const existing = uniqueCommitteeMap.get(c.committeeId);
        if (!existing || (c.isLeader && !existing.isLeader)) {
            uniqueCommitteeMap.set(c.committeeId, c);
        }
    }
    const uniqueCommittees = [...uniqueCommitteeMap.values()];

    // ── Borrelbar & Intro ───────────────────────────────────────────
    const borrelbarClaimed = borrelbarRows.length > 0;
    const introIsLeader = introLeaderRows.length > 0 || introParentRows.length > 0;
    const introParticipated = introIsLeader || introSignupRows.length > 0;
    const introGroupName = introLeaderRows[0]?.groupName ?? null;

    // ── Bestuurshistorie & Lidmaatschap ─────────────────────────────
    const wasBoardMemberInYear = boardMemberRows.some((r) => r.boardYear?.includes(String(year)));
    let earliestBoardYear: number | null = null;
    for (const r of boardMemberRows) {
        const match = /(\d{4})/.exec(r.boardYear ?? '');
        if (!match) continue;
        const y = Number(match[1]);
        if (earliestBoardYear === null || y < earliestBoardYear) earliestBoardYear = y;
    }

    const membership = computeMembershipDays(
        {
            payments: membershipPayments.map((p) => p.paidAt),
            history: membershipHistory,
            lastPayment: toDateOnly(userRows[0]?.lastPayment ?? null),
            expiry: toDateOnly(userRows[0]?.expiry ?? null),
            earliestBoardYear
        },
        new Date(),
        year
    );

    // ── Eerlijke topPercent binnen targetYear-cohort (score > 0) ────
    const myScore = aggregate.cohortScores[user.id] ?? computeWrappedScore({
        activities: sortedEvents.length,
        pubCrawls: distinctPubCrawlIds.size,
        trips: tripRows.length,
        stickers: stickerRows.length,
        merchItems: merchRows[0]?.items ?? 0,
        committees: uniqueCommittees.length,
        committeeLeaders: uniqueCommittees.filter((c) => c.isLeader).length,
        borrelbarClaimed,
        introParticipated,
        introLeader: introIsLeader
    });
    const topPercent = computeTopPercent(myScore, Object.values(aggregate.cohortScores));

    const attendanceDates = collectWrappedAttendanceDates({
        events: sortedEvents.map((e) => ({ startDate: e.date, endDate: e.endDate })),
        trips: tripRows.map((t) => ({ startDate: t.startDate, endDate: t.endDate })),
        pubCrawlDates: pubCrawlRows.map((p) => p.date),
        introDates: introParticipated ? aggregate.introPlanningDates : [],
        window: win
    });

    const stats: Omit<SamuWrappedStats, 'badges'> = {
        year,
        firstName: userRows[0]?.firstName?.trim() || user.firstName,
        activities: {
            total: sortedEvents.length,
            checkedIn: sortedEvents.filter((e) => e.checkedIn).length,
            photographerCount,
            topCommittee: topOf(committeeNames),
            busiestMonth: topOf(monthNames),
            favoriteWeekday: topOf(weekdayNames),
            longestSignupRun,
            fastestSignup,
            dates: attendanceDates
        },
        samu: aggregate.samu,
        pubCrawls: {
            total: distinctPubCrawlIds.size,
            tickets: totalPubCrawlTickets
        },
        stickers: {
            total: stickerRows.length,
            allTime: stickerAllTime[0]?.value ?? 0,
            cities: cities.size,
            countries: countries.size,
            farthest
        },
        trips: [...new Set(tripRows.map((t) => t.name).filter((n): n is string => !!n))],
        merch: { items: merchRows[0]?.items ?? 0 },
        borrelbar: { claimed: borrelbarClaimed },
        intro: {
            participated: introParticipated,
            isLeader: introIsLeader,
            groupName: introGroupName
        },
        committees: {
            names: uniqueCommittees.map((c) => c.name),
            leaderOf: uniqueCommittees.filter((c) => c.isLeader).length
        },
        membership,
        topPercent,
        totalSpent: Math.round((spentRows.at(0)?.total ?? 0) * 100) / 100
    };

    const persona = pickPersona(stats);
    const badges = computeWrappedBadges({
        userId: user.id,
        year,
        signups: sortedEvents.map((e) => ({
            eventId: e.eventId,
            eventDate: e.date,
            committee: e.committee,
            signupHour: e.signupHour,
            minutesAfterPublish: bulkMigratedSet.has(e.eventId) ? null : e.minutesAfterPublish,
            minutesBeforeDeadline: e.minutesBeforeDeadline
        })),
        stickers: stickerRows.map((s) => ({ lat: s.lat, lng: s.lng, hour: s.hour })),
        trips: tripRows.map((t) => ({ minutesToDeposit: t.minutesToDeposit })),
        currentCommittees: uniqueCommittees.map((c) => ({ name: c.name, azureGroupId: c.azureGroupId })),
        wasBoardMemberInYear,
        stickerCountries: countries.size,
        memberSince: membership.memberSince,
        daysMember: membership.daysMember,
        fallback: persona,
        leaderboards: {
            yearEvents: aggregate.yearEvents,
            signupCountLeaders: aggregate.signupCountLeaders,
            stickerCountLeaders: aggregate.stickerCountLeaders,
            firstSignupLeaders: aggregate.firstSignupLeaders,
            farthestStickerLeader: aggregate.farthestStickerLeader,
            neighbourhoodStickerLeader: aggregate.neighbourhoodStickerLeader,
            pioneerCities: aggregate.pioneerCitiesByUser[user.id] ?? 0,
            pioneerCountries: aggregate.pioneerCountriesByUser[user.id] ?? 0
        }
    });

    return { ...stats, badges };
}

function pickPersona(s: Omit<SamuWrappedStats, 'badges'>): WrappedPersona {
    const a = s.activities.total;

    if (s.committees.leaderOf > 0) {
        return { emoji: '🚀', title: 'De Kartrekker', description: 'Jij zet dingen in beweging. Zonder jou geen Samu zoals we die kennen.' };
    }
    if (s.intro.isLeader) {
        return { emoji: '🎒', title: 'De Intro-Ouder', description: 'Jij wees de nieuwe generatie de weg tijdens de Intro.' };
    }
    if (s.stickers.total >= 10) {
        return { emoji: '🗺️', title: 'De Stickerplakker', description: 'Waar je ook komt, Salve Mundi is al geweest. Jij markeert de wereld.' };
    }
    if (a >= 15) {
        return { emoji: '🏆', title: 'De Vaste Waarde', description: 'Als er iets te doen is, ben jij er.' };
    }
    if (s.pubCrawls.total >= 2) {
        return { emoji: '🍻', title: 'Het Feestbeest', description: 'Geen kroeg is veilig voor jou. Proost op een legendarisch jaar!' };
    }
    if (s.trips.length > 0) {
        return { emoji: '✈️', title: 'De Reislustige', description: 'Jij pakt je koffer en gaat. De beste herinneringen maak je onderweg.' };
    }
    if (s.committees.names.length >= 2) {
        return { emoji: '🧩', title: 'De Allesregelaar', description: 'Meerdere commissies tegelijk. Waar haal je de tijd vandaan?' };
    }
    if (s.committees.names.length === 1) {
        return { emoji: '💪', title: 'De Actieve Kracht', description: 'Achter de schermen maak jij het verschil voor iedereen.' };
    }
    if (a >= 5) {
        return { emoji: '🎉', title: 'Het Gezelligheidsdier', description: 'Jij weet waar het feest is.' };
    }
    if (a >= 1) {
        return { emoji: '🎯', title: 'De Selectieve Genieter', description: 'Je kiest je momenten zorgvuldig, en die waren raak.' };
    }
    return { emoji: '🌱', title: 'De Rustige Kracht', description: 'Dit jaar was rustig. Volgend jaar zien we je graag vaker.' };
}
