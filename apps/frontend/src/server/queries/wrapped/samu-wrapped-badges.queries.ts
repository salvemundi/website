import 'server-only';
import { db, schema } from '@salvemundi/db';
import { and, asc, eq, gte, isNotNull, lt, sql } from 'drizzle-orm';
import { type WrappedBadge, type WrappedPersona } from '@/lib/wrapped/samu-wrapped.types';
import { COMMITTEES } from '@/shared/lib/permissions-config';
import { ACCOUNT_EMAILS, SIGNUP_TIMES_RELIABLE_FROM, accountEmailMatches, accountEmailsTable, accountIdOf } from './samu-wrapped-accounts';

// ── Drempels ────────────────────────────────────────────────────────
const MIN_FIRST_SIGNUPS = 2; // Snelle Jelle: minstens zo vaak als eerste
const MIN_SIGNUPS_EARLY_BIRD = 3; // Early Bird: pas meetellen vanaf zoveel aanmeldingen
const EARLY_BIRD_AVG_HOURS = 24; // Early Bird: gemiddeld binnen zoveel uur na publicatie aangemeld
const FAST_SIGNUP_MINUTES = 5;
const LAST_MINUTE_MINUTES = 60;
const MIN_LAST_MINUTE = 2;
const MIN_NIGHT_SIGNUPS = 2;
const MIN_MONTH_STREAK = 3;
const MIN_COMMITTEES_HOPPER = 4;
const MIN_COMMITTEES_TIGER = 3; // Commissietijger: nu in zoveel commissies tegelijk
const MIN_COMMITTEES_CENTIPEDE = 5; // Duizendpoot: nu in zoveel commissies tegelijk
const NEIGHBOURHOOD_KM = 1;
const MIN_NEIGHBOURHOOD_STICKERS = 3;
const FAST_DEPOSIT_MINUTES = 60;
const VETERAN_DAYS = 3 * 365;
const ALL_IN_SHARE = 0.9; // Alles-of-niets: bij minstens dit deel van alle activiteiten
const MIN_EVENTS_ALL_IN = 5; // Alles-of-niets: pas vanaf zoveel activiteiten in het jaar
const MIN_STICKERS_KING = 3; // Stickerkoning(in): minimaal aantal stickers
const MIN_COUNTRIES_TRAVELLER = 3; // Wereldreiziger: stickers in zoveel landen
const MIN_COMMITTEES_OMNIVORE = 3; // Allesvreter: pas zinvol als zoveel commissies iets organiseerden
const MIN_SIGNUPS_NUMBER_ONE = 3; // Nummer 1: minimaal aantal activiteiten

/** Wat de hoofdquery al over de gebruiker weet. */
export interface BadgeUserSignup {
    eventId: number;
    eventDate: string;
    committee: string | null;
    signupHour: number | null;
    minutesAfterPublish: number | null;
    minutesBeforeDeadline: number | null;
}

export interface BadgeUserSticker {
    lat: number | null;
    lng: number | null;
    hour: number | null;
}

export interface BadgeUserTrip {
    minutesToDeposit: number | null;
}

export interface BadgeContext {
    userId: string;
    year: number;
    start: string;
    end: string;
    signups: BadgeUserSignup[];
    stickers: BadgeUserSticker[];
    trips: BadgeUserTrip[];
    /** Commissies waar de gebruiker nu in zit. */
    currentCommittees: { name: string; azureGroupId: string | null }[];
    /** In hoeveel verschillende landen de gebruiker dit jaar stickers plakte. */
    stickerCountries: number;
    memberSince: string | null;
    daysMember: number | null;
    distanceKm: (lat: number, lng: number) => number;
    fallback: WrappedPersona;
}

/**
 * Alle badges op volgorde van zeldzaamheid (zeldzaamste eerst).
 * De eerste verdiende badge komt op de deelkaart.
 */
type BadgeId =
    | 'alles-of-niets' | 'nummer-1' | 'jaarrond' | 'eerste-en-laatste' | 'allesvreter'
    | 'stickerkoning' | 'wereldreiziger' | 'bestuurslid'
    | 'snelle-jelle' | 'verste-sticker' | 'buurtbaas' | 'pionier' | 'early-bird'
    | 'binnen-5-minuten' | 'stickeren-3-uur' | 'nachtbraker' | 'last-minute' | 'direct-betaald'
    | 'streak' | 'duizendpoot' | 'commissietijger' | 'commissie-hopper' | 'veteraan' | 'groentje';

const RARITY: BadgeId[] = [
    'nummer-1', 'stickerkoning', 'bestuurslid', 'duizendpoot', 'commissietijger', 'commissie-hopper',
    'alles-of-niets', 'jaarrond', 'eerste-en-laatste', 'allesvreter', 'wereldreiziger', 'snelle-jelle',
    'verste-sticker', 'buurtbaas', 'pionier', 'binnen-5-minuten', 'stickeren-3-uur', 'nachtbraker', 'last-minute', 'early-bird', 'direct-betaald', 'streak', 'veteraan', 'groentje'
];

function times(n: number): string {
    return n === 1 ? 'één keer' : `${n} keer`;
}

function longestMonthStreak(dates: string[]): number {
    const months = [...new Set(dates.map((d) => Number(d.slice(5, 7))))].sort((a, b) => a - b);
    let best = 0;
    let run = 0;
    let prev = -1;
    for (const m of months) {
        run = m === prev + 1 ? run + 1 : 1;
        best = Math.max(best, run);
        prev = m;
    }
    return best;
}

export async function getWrappedBadgesInternal(ctx: BadgeContext): Promise<{ featured: WrappedBadge; others: WrappedBadge[] }> {
    const earned = new Map<BadgeId, WrappedBadge>();
    const add = (id: BadgeId, emoji: string, title: string, description: string) => earned.set(id, { id, emoji, title, description });

    const [signupRanking, stickerRows, pioneer, yearEvents, signupCounts, stickerCounts] = await Promise.all([
        ctx.signups.length > 0 ? getSignupRanking(ctx) : null,
        ctx.stickers.length > 0 ? getYearStickerPositions(ctx) : [],
        ctx.stickers.length > 0 ? getPioneerCounts(ctx) : { cities: 0, countries: 0 },
        ctx.signups.length > 0 ? getYearEvents(ctx) : Promise.resolve<YearEvent[]>([]),
        ctx.signups.length > 0 ? getSignupCountRanking(ctx) : null,
        ctx.stickers.length > 0 ? getStickerCountRanking(ctx) : null
    ]);

    // ── Zeldzaam: het hele jaar ─────────────────────────────────────
    const myEventIds = new Set(ctx.signups.map((s) => s.eventId));
    if (yearEvents.length >= MIN_EVENTS_ALL_IN) {
        const attended = yearEvents.filter((e) => myEventIds.has(e.id)).length;
        const share = attended / yearEvents.length;
        if (share >= ALL_IN_SHARE) {
            const text = attended === yearEvents.length
                ? `Je was bij alle ${yearEvents.length} activiteiten van ${ctx.year}. Zonder jou was het geen feest.`
                : `Je was bij ${attended} van de ${yearEvents.length} activiteiten van ${ctx.year}. Jij mist echt niks.`;
            add('alles-of-niets', '💯', 'Alles-of-niets', text);
        }
    }
    if (signupCounts && signupCounts.mine >= MIN_SIGNUPS_NUMBER_ONE && signupCounts.mine === signupCounts.max && signupCounts.atMax === 1) {
        add('nummer-1', '👑', 'Nummer 1', `Niemand ging naar zoveel activiteiten als jij: ${signupCounts.mine} in ${ctx.year}.`);
    }
    const months = new Set(ctx.signups.map((s) => s.eventDate.slice(5, 7)));
    if (months.size === 12) {
        add('jaarrond', '📅', 'Jaarrond', `Elke maand van ${ctx.year} was je bij minstens één activiteit. Januari tot en met december.`);
    }
    const firstEvent = yearEvents.at(0);
    const lastEvent = yearEvents.at(-1);
    if (firstEvent && lastEvent && firstEvent.id !== lastEvent.id && myEventIds.has(firstEvent.id) && myEventIds.has(lastEvent.id)) {
        add('eerste-en-laatste', '🎬', 'Eerste én laatste', `Je opende het jaar bij ${firstEvent.name} en sloot af bij ${lastEvent.name}.`);
    }
    const organisers = [...new Set(yearEvents.map((e) => e.committee).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'nl'));
    const myCommittees = new Set(ctx.signups.map((s) => s.committee).filter(Boolean));
    if (organisers.length >= MIN_COMMITTEES_OMNIVORE && organisers.every((c) => myCommittees.has(c))) {
        add('allesvreter', '🍽️', 'Allesvreter', `Je ging naar activiteiten van álle ${organisers.length} commissies: ${listNl(organisers)}.`);
    }

    // ── Zeldzaam: stickers ──────────────────────────────────────────
    if (stickerCounts && stickerCounts.mine >= MIN_STICKERS_KING && stickerCounts.mine === stickerCounts.max && stickerCounts.atMax === 1) {
        add('stickerkoning', '🏆', 'Stickerkoning(in)', `Niemand plakte zoveel Samu-stickers als jij: ${stickerCounts.mine} in ${ctx.year}.`);
    }
    if (ctx.stickerCountries >= MIN_COUNTRIES_TRAVELLER) {
        add('wereldreiziger', '✈️', 'Wereldreiziger', `Je plakte dit jaar Samu-stickers in ${ctx.stickerCountries} landen.`);
    }

    // ── Zeldzaam: bestuur ───────────────────────────────────────────
    if (ctx.currentCommittees.some((c) => c.azureGroupId === COMMITTEES.BESTUUR)) {
        add('bestuurslid', '🎩', 'Bestuurslid', 'Jij zit in het bestuur. Bedankt voor al je uren voor Salve Mundi!');
    }

    // ── Aanmelden ───────────────────────────────────────────────────
    if (signupRanking && signupRanking.myFirsts >= MIN_FIRST_SIGNUPS && signupRanking.myFirsts === signupRanking.maxFirsts) {
        add('snelle-jelle', '🥇', 'Snelle Jelle',
            `Niemand was zo vaak als eerste aangemeld als jij: ${times(signupRanking.myFirsts)} stond jouw naam bovenaan de lijst.`);
    }

    const delays = ctx.signups
        .map((s) => s.minutesAfterPublish)
        .filter((m): m is number => m !== null && m >= 0);
    if (delays.length >= MIN_SIGNUPS_EARLY_BIRD) {
        const avgHours = delays.reduce((sum, m) => sum + m, 0) / delays.length / 60;
        if (avgHours <= EARLY_BIRD_AVG_HOURS) {
            const shown = avgHours < 1 ? `${Math.max(1, Math.round(avgHours * 60))} minuten` : `${Math.round(avgHours)} uur`;
            add('early-bird', '🐦', 'Early Bird',
                `Gemiddeld meldde je je binnen ${shown} na publicatie aan. De vroege vogel vangt het ticket.`);
        }
    }

    const fast = ctx.signups.filter((s) => s.minutesAfterPublish !== null && s.minutesAfterPublish >= 0 && s.minutesAfterPublish <= FAST_SIGNUP_MINUTES).length;
    if (fast > 0) {
        add('binnen-5-minuten', '⚡', 'Binnen 5 minuten',
            `${fast === 1 ? 'Eén keer' : `${fast} keer`} meldde je je aan binnen ${FAST_SIGNUP_MINUTES} minuten nadat een activiteit online kwam. Notificaties aan, zeker?`);
    }

    const lastMinute = ctx.signups.filter((s) => s.minutesBeforeDeadline !== null && s.minutesBeforeDeadline >= 0 && s.minutesBeforeDeadline <= LAST_MINUTE_MINUTES).length;
    if (lastMinute >= MIN_LAST_MINUTE) {
        add('last-minute', '😅', 'Last Minute Larry', `${times(lastMinute)} meldde je je aan in het laatste uur voor de deadline. Spannend!`);
    }

    const night = ctx.signups.filter((s) => s.signupHour !== null && s.signupHour >= 0 && s.signupHour < 5).length;
    if (night >= MIN_NIGHT_SIGNUPS) {
        add('nachtbraker', '🌙', 'Nachtbraker', `${times(night)} meldde je je aan tussen middernacht en 5 uur 's nachts. Slapen kan altijd nog.`);
    }

    // ── Patronen ────────────────────────────────────────────────────
    const streak = longestMonthStreak(ctx.signups.map((s) => s.eventDate));
    if (streak >= MIN_MONTH_STREAK) {
        add('streak', '🔥', 'On Fire', `${streak} maanden op rij was je bij minstens één activiteit. Die streak breek je niet zomaar.`);
    }

    // ── Commissies (huidige situatie) ───────────────────────────────
    const currentCommittees = new Set(ctx.currentCommittees.map((c) => c.name)).size;
    // Alleen de hoogste trede: wie in 5+ commissies zit krijgt Duizendpoot, niet ook Commissietijger
    if (currentCommittees >= MIN_COMMITTEES_CENTIPEDE) {
        add('duizendpoot', '🐛', 'Duizendpoot', `Je zit nu in ${currentCommittees} commissies. Heb je er een paar armen bij gekregen?`);
    } else if (currentCommittees >= MIN_COMMITTEES_TIGER) {
        add('commissietijger', '🐯', 'Commissietijger', `Je zit nu in ${currentCommittees} commissies tegelijk. Waar haal je de tijd vandaan?`);
    }

    const committees = new Set(ctx.signups.map((s) => s.committee).filter(Boolean)).size;
    if (committees >= MIN_COMMITTEES_HOPPER) {
        add('commissie-hopper', '🧭', 'Commissie-hopper', `Je ging naar activiteiten van ${committees} verschillende commissies. Jij kent ze allemaal.`);
    }

    // ── Stickers ────────────────────────────────────────────────────
    if (stickerRows.length > 0) {
        let globalMax = 0;
        let myMax = -1;
        const nearCounts = new Map<string, number>();
        for (const s of stickerRows) {
            const km = ctx.distanceKm(s.lat, s.lng);
            globalMax = Math.max(globalMax, km);
            if (s.userId === ctx.userId) myMax = Math.max(myMax, km);
            if (km <= NEIGHBOURHOOD_KM && s.userId) nearCounts.set(s.userId, (nearCounts.get(s.userId) ?? 0) + 1);
        }
        if (myMax >= 0 && myMax === globalMax) {
            add('verste-sticker', '🌍', 'Verste Sticker van Samu',
                `Geen enkele Samu-sticker van ${ctx.year} hangt verder weg dan die van jou: ${Math.round(myMax).toLocaleString('nl-NL')} km van Fontys.`);
        }
        const myNear = nearCounts.get(ctx.userId) ?? 0;
        if (myNear >= MIN_NEIGHBOURHOOD_STICKERS && myNear === Math.max(...nearCounts.values())) {
            add('buurtbaas', '🧲', 'Buurtbaas', `Niemand plakte zoveel stickers rond Fontys als jij: ${myNear} binnen ${NEIGHBOURHOOD_KM} km.`);
        }
    }

    const lateStickers = ctx.stickers.filter((s) => s.hour !== null && s.hour >= 1 && s.hour < 5).length;
    if (lateStickers > 0) {
        add('stickeren-3-uur', '🌃', "Stickeren om 3 uur 's nachts",
            `${lateStickers === 1 ? 'Eén sticker' : `${lateStickers} stickers`} plakte je midden in de nacht. Wat deed je daar eigenlijk?`);
    }

    if (pioneer.cities > 0 || pioneer.countries > 0) {
        const parts = [
            pioneer.countries > 0 ? `${pioneer.countries} ${pioneer.countries === 1 ? 'land' : 'landen'}` : null,
            pioneer.cities > 0 ? `${pioneer.cities} ${pioneer.cities === 1 ? 'stad' : 'steden'}` : null
        ].filter(Boolean).join(' en ');
        add('pionier', '🏁', 'Pionier', `Jij plakte de allereerste Samu-sticker ooit in ${parts}.`);
    }

    // ── Reizen ──────────────────────────────────────────────────────
    if (ctx.trips.some((t) => t.minutesToDeposit !== null && t.minutesToDeposit >= 0 && t.minutesToDeposit <= FAST_DEPOSIT_MINUTES)) {
        add('direct-betaald', '💸', 'Direct Betaald', 'Aangemeld en binnen een uur de aanbetaling gedaan. De penningmeester is fan.');
    }

    // ── Lidmaatschap ────────────────────────────────────────────────
    if (ctx.daysMember !== null && ctx.daysMember >= VETERAN_DAYS) {
        add('veteraan', '🧓', 'Veteraan', `Al ${Math.floor(ctx.daysMember / 365)} jaar lid. Jij hebt Samu zien groeien.`);
    }
    if (ctx.memberSince?.startsWith(String(ctx.year)) && ctx.signups.length > 0) {
        add('groentje', '🐣', 'Groentje', 'Dit jaar lid geworden en meteen van de partij. Wat een start!');
    }

    const ordered = RARITY.map((id) => earned.get(id)).filter((b): b is WrappedBadge => !!b);
    const featured = ordered.at(0);
    return {
        featured: featured ?? { id: 'persona', ...ctx.fallback },
        others: ordered.slice(1)
    };
}

/**
 * Vergelijkt aanmeldgedrag met de andere leden; aanmeldingen zonder account (gasten) tellen niet mee.
 * Geeft alleen het maximum en de eigen waarde terug — nooit gegevens van anderen.
 */
async function getSignupRanking(ctx: BadgeContext) {
    const s = schema.event_signups;
    const e = schema.events;
    const account = accountIdOf(s.directus_relations);
    const yearFilter = and(
        eq(s.payment_status, 'paid'),
        isNotNull(account),
        gte(s.created_at, SIGNUP_TIMES_RELIABLE_FROM),
        gte(e.event_date, ctx.start),
        lt(e.event_date, ctx.end)
    );

    // Wie meldde zich per activiteit als eerste aan?
    const firsts = db
        .selectDistinctOn([s.event_id], { who: sql<string>`${account}`.as('who') })
        .from(s)
        .innerJoin(e, eq(e.id, s.event_id))
        .leftJoin(accountEmailsTable, accountEmailMatches(s.participant_email))
        .where(yearFilter)
        .orderBy(s.event_id, asc(s.created_at))
        .as('firsts');

    const firstCounts = db
        .select({ who: firsts.who, c: sql<number>`COUNT(*)`.as('c') })
        .from(firsts)
        .groupBy(firsts.who)
        .as('first_counts');

    const firstRow = await db.select({
        max: sql<number>`COALESCE(MAX(${firstCounts.c}), 0)::int`,
        mine: sql<number>`COALESCE(MAX(${firstCounts.c}) FILTER (WHERE ${firstCounts.who} = ${ctx.userId}), 0)::int`
    }).from(firstCounts);

    return {
        maxFirsts: firstRow[0]?.max ?? 0,
        myFirsts: firstRow[0]?.mine ?? 0
    };
}

/** "a, b en c" */
function listNl(items: string[]): string {
    return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} en ${items.at(-1) ?? ''}`;
}

/** Gepubliceerde activiteiten van het jaar die al geweest zijn, op datum. */
interface YearEvent { id: number; name: string; committee: string | null }

async function getYearEvents(ctx: BadgeContext): Promise<YearEvent[]> {
    const today = new Date().toISOString().slice(0, 10);
    const until = today < ctx.end ? today : ctx.end;
    return db
        .select({ id: schema.events.id, name: schema.events.name, committee: schema.committees.name })
        .from(schema.events)
        .leftJoin(schema.committees, eq(schema.events.committee_id, schema.committees.id))
        .where(and(
            eq(schema.events.status, 'published'),
            gte(schema.events.event_date, ctx.start),
            lt(schema.events.event_date, until)
        ))
        .orderBy(asc(schema.events.event_date), asc(schema.events.event_time), asc(schema.events.id));
}

/** Aantal betaalde aanmeldingen per persoon: alleen het maximum, hoeveel mensen dat haalden en de eigen waarde. */
async function getSignupCountRanking(ctx: BadgeContext) {
    return rankRow(await db.execute<{ max: number; at_max: number; mine: number }>(sql`
        -- Iedereen herkend aan zijn account (zoals de top-%-berekening); gasten zonder account tellen niet mee.
        WITH users AS (
            ${ACCOUNT_EMAILS}
        ),
        counts AS (
            SELECT COALESCE(s.directus_relations::text, u.id) AS who, COUNT(DISTINCT s.event_id) AS c
            FROM event_signups s
            JOIN events e ON e.id = s.event_id
            LEFT JOIN users u ON u.email = LOWER(s.participant_email)
            WHERE s.payment_status = 'paid'
              AND e.event_date >= ${ctx.start}::date AND e.event_date < ${ctx.end}::date
              AND COALESCE(s.directus_relations::text, u.id) IS NOT NULL
            GROUP BY 1
        )
        SELECT COALESCE(MAX(c), 0)::int AS max,
               (COUNT(*) FILTER (WHERE c = (SELECT MAX(c) FROM counts)))::int AS at_max,
               COALESCE(MAX(c) FILTER (WHERE who = ${ctx.userId}), 0)::int AS mine
        FROM counts
    `));
}

/** Aantal stickers per persoon dit jaar: alleen het maximum, hoeveel mensen dat haalden en de eigen waarde. */
async function getStickerCountRanking(ctx: BadgeContext) {
    return rankRow(await db.execute<{ max: number; at_max: number; mine: number }>(sql`
        WITH counts AS (
            SELECT st.user_created::text AS who, COUNT(*) AS c
            FROM "Stickers" st
            WHERE st.user_created IS NOT NULL
              AND st.date_created >= ${ctx.start}::date AND st.date_created < ${ctx.end}::date
            GROUP BY st.user_created
        )
        SELECT COALESCE(MAX(c), 0)::int AS max,
               (COUNT(*) FILTER (WHERE c = (SELECT MAX(c) FROM counts)))::int AS at_max,
               COALESCE(MAX(c) FILTER (WHERE who = ${ctx.userId}), 0)::int AS mine
        FROM counts
    `));
}

function rankRow(rows: { max: number; at_max: number; mine: number }[]) {
    const row = rows.at(0);
    return { max: Number(row?.max ?? 0), atMax: Number(row?.at_max ?? 0), mine: Number(row?.mine ?? 0) };
}

/** Posities van alle stickers van dit jaar (alleen server-side gebruikt, niet teruggegeven). */
async function getYearStickerPositions(ctx: BadgeContext): Promise<{ userId: string | null; lat: number; lng: number }[]> {
    const rows = await db
        .select({ userId: schema.Stickers.user_created, lat: schema.Stickers.latitude, lng: schema.Stickers.longitude })
        .from(schema.Stickers)
        .where(and(
            gte(schema.Stickers.date_created, ctx.start),
            lt(schema.Stickers.date_created, ctx.end),
            sql`${schema.Stickers.latitude} IS NOT NULL`,
            sql`${schema.Stickers.longitude} IS NOT NULL`
        ));
    return rows.filter((r): r is { userId: string | null; lat: number; lng: number } => r.lat !== null && r.lng !== null);
}

/** In hoeveel steden/landen plakte de gebruiker dit jaar de allereerste Samu-sticker ooit? */
async function getPioneerCounts(ctx: BadgeContext): Promise<{ cities: number; countries: number }> {
    const st = schema.Stickers;
    const countFirsts = async (column: typeof st.city | typeof st.country) => {
        const key = sql`LOWER(TRIM(${column}))`;
        const firsts = db
            .selectDistinctOn([key], { userId: st.user_created, createdAt: st.date_created })
            .from(st)
            .where(and(sql`${column} IS NOT NULL`, sql`TRIM(${column}) <> ''`, sql`${st.date_created} IS NOT NULL`))
            .orderBy(key, asc(st.date_created))
            .as('firsts');
        const rows = await db
            .select({ c: sql<number>`COUNT(*)::int` })
            .from(firsts)
            .where(and(eq(firsts.userId, ctx.userId), gte(firsts.createdAt, ctx.start), lt(firsts.createdAt, ctx.end)));
        return rows[0]?.c ?? 0;
    };
    const [cities, countries] = await Promise.all([countFirsts(st.city), countFirsts(st.country)]);
    return { cities, countries };
}

/** Langste reeks opeenvolgende gepubliceerde activiteiten van het jaar waarvoor de gebruiker zich aanmeldde. */
export async function getLongestSignupRunInternal(myEventIds: Set<number>, start: string, end: string): Promise<{ count: number; events: string[] }> {
    if (myEventIds.size < 3) return { count: 0, events: [] };
    const events = await db
        .select({ id: schema.events.id, name: schema.events.name })
        .from(schema.events)
        .where(and(
            eq(schema.events.status, 'published'),
            gte(schema.events.event_date, start),
            lt(schema.events.event_date, end)
        ))
        .orderBy(asc(schema.events.event_date), asc(schema.events.event_time), asc(schema.events.id));

    let best: string[] = [];
    let run: string[] = [];
    for (const ev of events) {
        run = myEventIds.has(ev.id) ? [...run, ev.name] : [];
        if (run.length > best.length) best = run;
    }
    return { count: best.length, events: best };
}
