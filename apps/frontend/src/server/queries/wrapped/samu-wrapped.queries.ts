import 'server-only';
import { db, schema } from '@salvemundi/db';
import { and, eq, gte, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { type SamuWrappedStats, type WrappedNamedCount, type WrappedPersona } from '@/lib/wrapped/samu-wrapped.types';
import { ACCOUNT_EMAILS, SIGNUP_TIMES_RELIABLE_FROM, accountEmailMatches, accountEmailsTable, accountIdOf, getAccountEmailsInternal } from './samu-wrapped-accounts';
import { getLongestSignupRunInternal, getWrappedBadgesInternal } from './samu-wrapped-badges.queries';

export const SAMU_WRAPPED_FLAG = 'samu_wrapped';

// Fontys Rachelsmolen, Eindhoven — referentiepunt voor "verste sticker"
const HOME_LAT = 51.4511;
const HOME_LNG = 5.48;

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

/** Minimaal aantal actieve deelnemers voordat we een percentiel tonen (anders zegt het niks). */
const MIN_PARTICIPANTS_FOR_PERCENTILE = 10;

export async function isSamuWrappedEnabledInternal(): Promise<boolean> {
    const rows = await db
        .select({ is_active: schema.feature_flags.is_active })
        .from(schema.feature_flags)
        .where(eq(schema.feature_flags.name, SAMU_WRAPPED_FLAG))
        .limit(1);
    return rows[0]?.is_active ?? false;
}

/** In januari en februari kijken we terug op het vorige jaar. */
export function getDefaultWrappedYear(now: Date = new Date()): number {
    return now.getMonth() <= 1 ? now.getFullYear() - 1 : now.getFullYear();
}

function topOf(values: string[]): WrappedNamedCount | null {
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    let best: WrappedNamedCount | null = null;
    for (const [name, count] of counts) {
        if (!best || count > best.count) best = { name, count };
    }
    return best;
}

function toDateOnly(value: string | null | undefined): string | null {
    if (!value) return null;
    return value.slice(0, 10);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface WrappedUserInput {
    id: string;
    email: string;
    firstName: string;
}

export async function getSamuWrappedStatsInternal(user: WrappedUserInput, year: number): Promise<SamuWrappedStats> {
    const start = `${year}-01-01`;
    const end = `${year + 1}-01-01`;
    const emails = await getAccountEmailsInternal(user.id, user.email);

    const [eventRows, pubCrawlRows, stickerRows, stickerAllTime, tripRows, merchRows, committeeRows, spentRows, userRows, membershipPayments, membershipHistory] = await Promise.all([
        db.select({
            eventId: schema.events.id,
            name: schema.events.name,
            date: schema.events.event_date,
            // Tijdstippen zijn NULL voor geïmporteerde aanmeldingen
            signupHour: sql<number | null>`CASE WHEN ${schema.event_signups.created_at} >= ${SIGNUP_TIMES_RELIABLE_FROM} THEN EXTRACT(HOUR FROM ${schema.event_signups.created_at} AT TIME ZONE 'Europe/Amsterdam')::int END`,
            minutesAfterPublish: sql<number | null>`CASE WHEN ${schema.event_signups.created_at} >= ${SIGNUP_TIMES_RELIABLE_FROM} THEN (EXTRACT(EPOCH FROM (${schema.event_signups.created_at} - COALESCE(${schema.events.publish_date} AT TIME ZONE 'UTC', ${schema.events.created_at}))) / 60)::float8 END`,
            minutesBeforeDeadline: sql<number | null>`CASE WHEN ${schema.event_signups.created_at} >= ${SIGNUP_TIMES_RELIABLE_FROM} THEN (EXTRACT(EPOCH FROM (COALESCE(${schema.events.registration_deadline}, (${schema.events.event_date} + COALESCE(${schema.events.event_time}, '00:00'::time)) AT TIME ZONE 'Europe/Amsterdam') - ${schema.event_signups.created_at})) / 60)::float8 END`,
            location: schema.events.location,
            checkedIn: schema.event_signups.checked_in,
            committee: schema.committees.name
        })
            .from(schema.event_signups)
            .innerJoin(schema.events, eq(schema.event_signups.event_id, schema.events.id))
            .leftJoin(schema.committees, eq(schema.events.committee_id, schema.committees.id))
            .where(and(
                or(
                    inArray(sql`LOWER(${schema.event_signups.participant_email})`, emails),
                    eq(schema.event_signups.directus_relations, user.id)
                ),
                eq(schema.event_signups.payment_status, 'paid'),
                gte(schema.events.event_date, start),
                lt(schema.events.event_date, end)
            )),

        db.select({
            id: schema.pub_crawl_signups.id,
            tickets: schema.pub_crawl_signups.amount_tickets
        })
            .from(schema.pub_crawl_signups)
            .innerJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
            .where(and(
                or(
                    inArray(sql`LOWER(${schema.pub_crawl_signups.email})`, emails),
                    eq(schema.pub_crawl_signups.directus_relations, user.id)
                ),
                eq(schema.pub_crawl_signups.payment_status, 'paid'),
                sql`COALESCE(${schema.pub_crawl_events.date}, ${schema.pub_crawl_signups.created_at}) >= ${start}::date`,
                sql`COALESCE(${schema.pub_crawl_events.date}, ${schema.pub_crawl_signups.created_at}) < ${end}::date`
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
                gte(schema.Stickers.date_created, start),
                lt(schema.Stickers.date_created, end)
            )),

        db.select({ value: sql<number>`COUNT(*)::int` })
            .from(schema.Stickers)
            .where(eq(schema.Stickers.user_created, user.id)),

        db.select({
            name: schema.trips.name,
            minutesToDeposit: sql<number | null>`(EXTRACT(EPOCH FROM (${schema.trip_signups.deposit_paid_at} AT TIME ZONE 'UTC' - ${schema.trip_signups.created_at})) / 60)::float8`
        })
            .from(schema.trip_signups)
            .innerJoin(schema.trips, eq(schema.trip_signups.trip_id, schema.trips.id))
            .where(and(
                or(
                    inArray(sql`LOWER(${schema.trip_signups.email})`, emails),
                    eq(schema.trip_signups.directus_relations, user.id)
                ),
                ne(schema.trip_signups.status, 'cancelled'),
                ne(schema.trip_signups.status, 'waitlist'),
                gte(schema.trips.start_date, start),
                lt(schema.trips.start_date, end)
            )),

        db.select({ items: sql<number>`COALESCE(SUM(${schema.webshop_preorder_lines.quantity}), 0)::int` })
            .from(schema.webshop_preorders)
            .innerJoin(schema.webshop_preorder_lines, eq(schema.webshop_preorder_lines.preorder_id, schema.webshop_preorders.id))
            .where(and(
                or(
                    eq(schema.webshop_preorders.user_id, user.id),
                    inArray(sql`LOWER(${schema.webshop_preorders.email})`, emails)
                ),
                eq(schema.webshop_preorders.deposit_paid, true),
                gte(schema.webshop_preorders.created_at, start),
                lt(schema.webshop_preorders.created_at, end)
            )),

        db.select({
            name: schema.committees.name,
            azureGroupId: schema.committees.azure_group_id,
            isLeader: schema.committee_members.is_leader
        })
            .from(schema.committee_members)
            .innerJoin(schema.committees, eq(schema.committee_members.committee_id, schema.committees.id))
            .where(eq(schema.committee_members.user_id, user.id)),

        db.select({ total: sql<number>`COALESCE(SUM(${schema.transactions.amount}), 0)::float` })
            .from(schema.transactions)
            .where(and(
                or(
                    eq(schema.transactions.user_id, user.id),
                    inArray(sql`LOWER(${schema.transactions.email})`, emails)
                ),
                eq(schema.transactions.payment_status, 'paid'),
                gte(schema.transactions.created_at, start),
                lt(schema.transactions.created_at, end)
            )),

        db.select({
            lastPayment: schema.directus_users.originele_betaaldatum,
            expiry: schema.directus_users.membership_expiry,
            firstName: schema.directus_users.first_name
        })
            .from(schema.directus_users)
            .where(eq(schema.directus_users.id, user.id))
            .limit(1),

        // Alle betaalde lidmaatschappen en statuswijzigingen, om de lidmaatschapsperiodes te reconstrueren
        db.select({ paidAt: sql<string>`${schema.transactions.created_at}::date::text` })
            .from(schema.transactions)
            .where(and(
                or(
                    eq(schema.transactions.user_id, user.id),
                    inArray(sql`LOWER(${schema.transactions.email})`, emails)
                ),
                eq(schema.transactions.product_type, 'membership'),
                eq(schema.transactions.payment_status, 'paid')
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

    // ── Activiteiten ────────────────────────────────────────────────
    const sortedEvents = [...eventRows].sort((a, b) => a.date.localeCompare(b.date));

    const monthNames = sortedEvents.map((e) => MONTHS[Number(e.date.slice(5, 7)) - 1] ?? '');
    const weekdayNames = sortedEvents.map((e) => {
        const [y, m, d] = e.date.slice(0, 10).split('-').map(Number);
        return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
    });
    const committeeNames = sortedEvents.map((e) => e.committee).filter((c): c is string => !!c);
    const locations = new Set(sortedEvents.map((e) => e.location?.trim().toLowerCase()).filter(Boolean));

    const [topPercent, longestSignupRun, samu] = await Promise.all([
        getOverallTopPercent(user.id, start, end),
        getLongestSignupRunInternal(new Set(sortedEvents.map((e) => e.eventId)), start, end),
        getSamuTotalsInternal(start, end)
    ]);

    let fastestSignup: SamuWrappedStats['activities']['fastestSignup'] = null;
    for (const e of sortedEvents) {
        if (e.minutesAfterPublish === null || e.minutesAfterPublish < 0) continue;
        const seconds = Math.round(e.minutesAfterPublish * 60);
        if (!fastestSignup || seconds < fastestSignup.seconds) fastestSignup = { name: e.name, seconds };
    }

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

    // ── Lidmaatschap ────────────────────────────────────────────────
    const membership = computeMembershipDays({
        payments: membershipPayments.map((p) => p.paidAt),
        history: membershipHistory,
        lastPayment: toDateOnly(userRows[0]?.lastPayment ?? null),
        expiry: toDateOnly(userRows[0]?.expiry ?? null)
    });

    const stats: Omit<SamuWrappedStats, 'persona' | 'badges'> = {
        year,
        firstName: userRows[0]?.firstName?.trim() || user.firstName,
        activities: {
            total: sortedEvents.length,
            checkedIn: sortedEvents.filter((e) => e.checkedIn).length,
            topCommittee: topOf(committeeNames),
            busiestMonth: topOf(monthNames),
            favoriteWeekday: topOf(weekdayNames),
            distinctLocations: locations.size,
            longestSignupRun,
            fastestSignup,
            dates: [...new Set(sortedEvents.map((e) => e.date.slice(0, 10)))]
        },
        samu,
        pubCrawls: {
            total: pubCrawlRows.length,
            tickets: pubCrawlRows.reduce((sum, r) => sum + (r.tickets ?? 1), 0)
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
        committees: {
            names: [...new Set(committeeRows.map((c) => c.name))],
            leaderOf: committeeRows.filter((c) => c.isLeader).length
        },
        membership,
        topPercent,
        totalSpent: Math.round((spentRows[0]?.total ?? 0) * 100) / 100
    };

    const persona = pickPersona(stats);
    const badges = await getWrappedBadgesInternal({
        userId: user.id,
        year,
        start,
        end,
        signups: sortedEvents.map((e) => ({
            eventId: e.eventId,
            eventDate: e.date,
            committee: e.committee,
            signupHour: e.signupHour,
            minutesAfterPublish: e.minutesAfterPublish,
            minutesBeforeDeadline: e.minutesBeforeDeadline
        })),
        stickers: stickerRows.map((s) => ({ lat: s.lat, lng: s.lng, hour: s.hour })),
        trips: tripRows,
        currentCommittees: committeeRows.map((c) => ({ name: c.name, azureGroupId: c.azureGroupId })),
        stickerCountries: new Set(stickerRows.map((st) => st.country?.trim().toLowerCase()).filter(Boolean)).size,
        memberSince: membership.memberSince,
        daysMember: membership.daysMember,
        distanceKm: (lat, lng) => haversineKm(HOME_LAT, HOME_LNG, lat, lng),
        fallback: persona
    });

    return { ...stats, persona, badges };
}

/**
 * Totalen van de hele vereniging voor het jaar. Alleen aantallen, geen persoonsgegevens.
 * Wrapped is voor leden: aanmeldingen zonder account (gasten) tellen niet mee.
 */
async function getSamuTotalsInternal(start: string, end: string): Promise<SamuWrappedStats['samu']> {
    const signupAccount = accountIdOf(schema.event_signups.directus_relations);
    const [events, signups, stickers, trips] = await Promise.all([
        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.events)
            .where(and(eq(schema.events.status, 'published'), gte(schema.events.event_date, start), lt(schema.events.event_date, end))),
        db.select({
            c: sql<number>`COUNT(*)::int`,
            people: sql<number>`COUNT(DISTINCT ${signupAccount})::int`
        })
            .from(schema.event_signups)
            .innerJoin(schema.events, eq(schema.events.id, schema.event_signups.event_id))
            .leftJoin(accountEmailsTable, accountEmailMatches(schema.event_signups.participant_email))
            .where(and(eq(schema.event_signups.payment_status, 'paid'), isNotNull(signupAccount), gte(schema.events.event_date, start), lt(schema.events.event_date, end))),
        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.Stickers)
            .where(and(gte(schema.Stickers.date_created, start), lt(schema.Stickers.date_created, end))),
        db.select({ c: sql<number>`COUNT(*)::int` })
            .from(schema.trips)
            .where(and(gte(schema.trips.start_date, start), lt(schema.trips.start_date, end)))
    ]);
    return {
        events: events[0]?.c ?? 0,
        signups: signups[0]?.c ?? 0,
        participants: signups[0]?.people ?? 0,
        stickers: stickers[0]?.c ?? 0,
        trips: trips[0]?.c ?? 0
    };
}

/**
 * Punten per onderdeel voor de samengestelde activiteitsscore ("top X%").
 * Activiteiten en kroegentochten tellen gelijk; een reis is een groter evenement;
 * stickers en merch tellen licht mee; commissiewerk zwaar.
 */
export const WRAPPED_SCORE_WEIGHTS = {
    activity: 1,
    pubCrawl: 1,
    trip: 3,
    sticker: 0.5,
    merchItem: 0.5,
    committee: 2,
    committeeLeader: 1
} as const;

/**
 * Berekent bij welk top-percentage de gebruiker hoort op basis van ALLE stats van het jaar:
 * activiteiten, kroegentochten, reizen, stickers, webshop-items en commissies.
 * Iedereen wordt herkend aan zijn account (directus_users.id), direct gekoppeld of via het e-mailadres;
 * aanmeldingen zonder account (gasten) tellen niet mee. Geeft geen gegevens van anderen terug.
 */
async function getOverallTopPercent(userId: string, start: string, end: string): Promise<number | null> {
    const w = WRAPPED_SCORE_WEIGHTS;
    const rows = await db.execute<{ total: number; at_least: number; mine: number }>(sql`
        WITH users AS (
            ${ACCOUNT_EMAILS}
        ),
        points AS (
            -- Activiteiten
            SELECT COALESCE(s.directus_relations::text, u.id) AS k, ${w.activity}::float8 AS p
            FROM event_signups s
            JOIN events e ON e.id = s.event_id
            LEFT JOIN users u ON u.email = LOWER(s.participant_email)
            WHERE s.payment_status = 'paid' AND e.event_date >= ${start}::date AND e.event_date < ${end}::date

            UNION ALL
            -- Kroegentochten
            SELECT COALESCE(ps.directus_relations::text, u.id), ${w.pubCrawl}::float8
            FROM pub_crawl_signups ps
            JOIN pub_crawl_events pe ON pe.id = ps.pub_crawl_event_id
            LEFT JOIN users u ON u.email = LOWER(ps.email)
            WHERE ps.payment_status = 'paid'
              AND COALESCE(pe.date, ps.created_at) >= ${start}::date AND COALESCE(pe.date, ps.created_at) < ${end}::date

            UNION ALL
            -- Reizen
            SELECT COALESCE(ts.directus_relations::text, u.id), ${w.trip}::float8
            FROM trip_signups ts
            JOIN trips t ON t.id = ts.trip_id
            LEFT JOIN users u ON u.email = LOWER(ts.email)
            WHERE ts.status NOT IN ('cancelled', 'waitlist') AND t.start_date >= ${start}::date AND t.start_date < ${end}::date

            UNION ALL
            -- Stickers
            SELECT st.user_created::text, ${w.sticker}::float8
            FROM "Stickers" st
            WHERE st.user_created IS NOT NULL AND st.date_created >= ${start}::date AND st.date_created < ${end}::date

            UNION ALL
            -- Webshop-items (aanbetaling binnen)
            SELECT COALESCE(wp.user_id::text, u.id), ${w.merchItem}::float8 * wl.quantity
            FROM webshop_preorders wp
            JOIN webshop_preorder_lines wl ON wl.preorder_id = wp.id
            LEFT JOIN users u ON u.email = LOWER(wp.email)
            WHERE wp.deposit_paid = true AND wp.created_at >= ${start}::date AND wp.created_at < ${end}::date

            UNION ALL
            -- Commissies (huidige lidmaatschappen) en leiderschap
            SELECT cm.user_id::text, ${w.committee}::float8 + CASE WHEN cm.is_leader THEN ${w.committeeLeader}::float8 ELSE 0 END
            FROM committee_members cm
            WHERE cm.user_id IS NOT NULL
        ),
        scores AS (
            SELECT k, SUM(p) AS score FROM points WHERE k IS NOT NULL GROUP BY k
        ),
        me AS (
            SELECT COALESCE((SELECT score FROM scores WHERE k = ${userId}), 0) AS score
        )
        SELECT
            COUNT(*)::int AS total,
            (COUNT(*) FILTER (WHERE scores.score >= me.score))::int AS at_least,
            MAX(me.score)::float8 AS mine
        FROM scores, me
    `);

    const row = rows.at(0);
    if (!row || row.mine <= 0 || row.total < MIN_PARTICIPANTS_FOR_PERCENTILE) return null;
    return Math.max(1, Math.ceil((row.at_least / row.total) * 100));
}

function pickPersona(s: Omit<SamuWrappedStats, 'persona' | 'badges'>): WrappedPersona {
    const a = s.activities.total;

    if (s.committees.leaderOf > 0) {
        return { emoji: '🚀', title: 'De Kartrekker', description: 'Jij zet dingen in beweging. Zonder jou geen Samu zoals we die kennen.' };
    }
    if (s.stickers.total >= 10) {
        return { emoji: '🗺️', title: 'De Stickerkoning', description: 'Waar je ook komt, Salve Mundi is al geweest. Jij markeert de wereld.' };
    }
    if (a >= 15) {
        return { emoji: '🏆', title: 'De Vaste Waarde', description: 'Als er iets te doen is, ben jij er.' };
    }
    if (s.pubCrawls.total >= 2) {
        return { emoji: '🍻', title: 'Het Feestbeest', description: 'Geen kroeg is veilig voor jou. Proost op een legendarisch jaar!' };
    }
    if (s.trips.length > 0) {
        return { emoji: '✈️', title: 'De Wereldreiziger', description: 'Jij pakt je koffer en gaat. De beste herinneringen maak je onderweg.' };
    }
    if (s.committees.names.length >= 2) {
        return { emoji: '🧩', title: 'De Duizendpoot', description: 'Meerdere commissies tegelijk. Waar haal je de tijd vandaan?' };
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

// ── Lidmaatschapsdagen ─────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

function toDayNumber(date: string): number {
    return Math.floor(new Date(`${date.slice(0, 10)}T00:00:00Z`).getTime() / DAY_MS);
}

function fromDayNumber(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function addYears(day: number, years: number): number {
    const d = new Date(day * DAY_MS);
    d.setUTCFullYear(d.getUTCFullYear() + years);
    return Math.floor(d.getTime() / DAY_MS);
}

interface MembershipInput {
    /** Datums (YYYY-MM-DD) van betaalde lidmaatschapstransacties, oplopend */
    payments: string[];
    /** Statuswijzigingen uit membership_history, oplopend */
    history: { at: string; status: string | null }[];
    /** originele_betaaldatum: datum van de laatste betaling (wordt bij verlenging overschreven) */
    lastPayment: string | null;
    expiry: string | null;
}

/**
 * Telt alleen de dagen waarop iemand echt lid was; periodes zonder lidmaatschap tellen niet mee.
 * Periodes komen uit:
 * - betaalde lidmaatschappen: elk één jaar; betaal je vóór je einddatum, dan loopt het jaar vanaf
 *   die einddatum (zelfde regel als de provisioning-service);
 * - de huidige periode uit het profiel (laatste betaaldatum t/m verloopdatum), ook voor leden van
 *   vóór de website zonder transacties;
 * - membership_history: van "active" tot de volgende andere status.
 * Overlappende periodes worden samengevoegd en alles wordt afgekapt op vandaag.
 */
export function computeMembershipDays(input: MembershipInput, now: Date = new Date()): SamuWrappedStats['membership'] {
    const today = Math.floor(now.getTime() / DAY_MS) + 1; // t/m vandaag
    const periods: [number, number][] = [];

    let paidUntil = -Infinity;
    for (const paidAt of input.payments) {
        const pay = toDayNumber(paidAt);
        const start = paidUntil > pay ? paidUntil : pay;
        const end = addYears(start, 1);
        periods.push([start, end]);
        paidUntil = end;
    }

    if (input.expiry) {
        const end = toDayNumber(input.expiry) + 1;
        // Zonder betaaldatum: een lidmaatschap duurt een jaar, dus vanaf een jaar vóór de verloopdatum
        const start = input.lastPayment ? toDayNumber(input.lastPayment) : addYears(end, -1);
        if (start < end) periods.push([start, end]);
    }

    let activeSince: number | null = null;
    for (const h of input.history) {
        const day = toDayNumber(h.at);
        if (h.status === 'active') {
            activeSince ??= day;
        } else if (activeSince !== null) {
            periods.push([activeSince, day]);
            activeSince = null;
        }
    }
    if (activeSince !== null) periods.push([activeSince, today]);

    const clipped = periods
        .map(([s, e]): [number, number] => [s, Math.min(e, today)])
        .filter(([s, e]) => e > s)
        .sort((x, y) => x[0] - y[0]);

    if (clipped.length === 0) return { memberSince: null, daysMember: null, hadBreak: false };

    const merged: [number, number][] = [];
    for (const [s, e] of clipped) {
        const last = merged.at(-1);
        if (last && s <= last[1]) last[1] = Math.max(last[1], e);
        else merged.push([s, e]);
    }

    return {
        memberSince: fromDayNumber(merged[0][0]),
        daysMember: merged.reduce((sum, [s, e]) => sum + (e - s), 0),
        hadBreak: merged.length > 1
    };
}
