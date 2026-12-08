import 'server-only';
import { type WrappedBadge, type WrappedPersona } from '@/lib/wrapped/samu-wrapped.types';
import { COMMITTEES } from '@/shared/lib/permissions-config';
import { formatEarlyBirdDuration } from './samu-wrapped.math';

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
const MIN_FARTHEST_STICKER_KM = 1;
const FAST_DEPOSIT_MINUTES = 60;
const VETERAN_DAYS = 3 * 365;
const ALL_IN_SHARE = 0.9; // Alles-of-niets: bij minstens dit deel van alle activiteiten
const MIN_EVENTS_ALL_IN = 5; // Alles-of-niets: pas vanaf zoveel activiteiten in het jaar
const MIN_STICKERS_KING = 3; // Stickerkoning(in): minimaal aantal stickers
const MIN_COUNTRIES_TRAVELLER = 3; // Wereldreiziger: stickers in zoveel landen
const MIN_COMMITTEES_OMNIVORE = 3; // Allesvreter: pas zinvol als zoveel commissies iets organiseerden
const MIN_SIGNUPS_NUMBER_ONE = 3; // Nummer 1: minimaal aantal activiteiten

export interface WrappedLeaderSummary {
    max: number;
    atMax: number;
    topUserIds: string[];
}

export interface WrappedYearEvent {
    id: number;
    name: string;
    committee: string | null;
}

export interface BadgeUserSignup {
    eventId: number;
    eventDate: string;
    committee: string | null;
    signupHour: number | null;
    /** null als event geen echte publish_date heeft of deel uitmaakt van een bulkmigratie-cluster */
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

export interface BadgeLeaderboards {
    yearEvents: WrappedYearEvent[];
    signupCountLeaders: WrappedLeaderSummary;
    stickerCountLeaders: WrappedLeaderSummary;
    firstSignupLeaders: WrappedLeaderSummary;
    farthestStickerLeader: WrappedLeaderSummary;
    neighbourhoodStickerLeader: WrappedLeaderSummary;
    pioneerCities: number;
    pioneerCountries: number;
}

export interface BadgeContext {
    userId: string;
    year: number;
    signups: BadgeUserSignup[];
    stickers: BadgeUserSticker[];
    trips: BadgeUserTrip[];
    currentCommittees: { name: string; azureGroupId: string | null }[];
    wasBoardMemberInYear: boolean;
    stickerCountries: number;
    memberSince: string | null;
    daysMember: number | null;
    fallback: WrappedPersona;
    leaderboards: BadgeLeaderboards;
}

type BadgeId =
    | 'nummer-1' | 'stickerkoning' | 'bestuurslid' | 'alles-of-niets' | 'jaarrond'
    | 'eerste-en-laatste' | 'allesvreter' | 'duizendpoot' | 'wereldreiziger'
    | 'snelle-jelle' | 'verste-sticker' | 'buurtbaas' | 'commissietijger'
    | 'pionier' | 'commissie-hopper' | 'binnen-5-minuten' | 'stickeren-3-uur'
    | 'nachtbraker' | 'last-minute' | 'early-bird' | 'direct-betaald'
    | 'streak' | 'veteraan' | 'groentje';

/**
 * Alle badges op volgorde van echte zeldzaamheid (zeldzaamste eerst).
 * De eerste verdiende badge komt op de deelkaart.
 */
const RARITY: readonly BadgeId[] = [
    'nummer-1',
    'stickerkoning',
    'bestuurslid',
    'alles-of-niets',
    'jaarrond',
    'eerste-en-laatste',
    'allesvreter',
    'duizendpoot',
    'wereldreiziger',
    'snelle-jelle',
    'verste-sticker',
    'buurtbaas',
    'commissietijger',
    'pionier',
    'commissie-hopper',
    'binnen-5-minuten',
    'stickeren-3-uur',
    'nachtbraker',
    'last-minute',
    'early-bird',
    'direct-betaald',
    'streak',
    'veteraan',
    'groentje'
];

function times(n: number): string {
    return n === 1 ? 'één keer' : `${n} keer`;
}

function listNl(items: readonly string[]): string {
    return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} en ${items.at(-1) ?? ''}`;
}

function longestMonthStreak(dates: readonly string[]): number {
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

function isUniqueLeader(summary: WrappedLeaderSummary, userId: string, minRequired: number): boolean {
    return summary.max >= minRequired && summary.atMax === 1 && summary.topUserIds.includes(userId);
}

export function computeWrappedBadges(ctx: BadgeContext): { featured: WrappedBadge; isFallback: boolean; others: WrappedBadge[] } {
    const earned = new Map<BadgeId, WrappedBadge>();
    const add = (id: BadgeId, emoji: string, title: string, description: string): void => {
        earned.set(id, { id, emoji, title, description });
    };

    const { leaderboards } = ctx;
    const { yearEvents } = leaderboards;
    const myEventIds = new Set(ctx.signups.map((s) => s.eventId));

    // ── Zeldzaam: het hele jaar ─────────────────────────────────────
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

    if (isUniqueLeader(leaderboards.signupCountLeaders, ctx.userId, MIN_SIGNUPS_NUMBER_ONE)) {
        add('nummer-1', '👑', 'Nummer 1', `Niemand ging naar zoveel activiteiten als jij: ${leaderboards.signupCountLeaders.max} in ${ctx.year}.`);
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
    const myCommittees = new Set(ctx.signups.map((s) => s.committee).filter((c): c is string => !!c));
    if (organisers.length >= MIN_COMMITTEES_OMNIVORE && organisers.every((c) => myCommittees.has(c))) {
        add('allesvreter', '🍽️', 'Allesvreter', `Je ging naar activiteiten van álle ${organisers.length} commissies: ${listNl(organisers)}.`);
    }

    // ── Zeldzaam: stickers ──────────────────────────────────────────
    if (isUniqueLeader(leaderboards.stickerCountLeaders, ctx.userId, MIN_STICKERS_KING)) {
        add('stickerkoning', '🏆', 'Stickerkoning(in)', `Niemand plakte zoveel Samu-stickers als jij: ${leaderboards.stickerCountLeaders.max} in ${ctx.year}.`);
    }

    if (ctx.stickerCountries >= MIN_COUNTRIES_TRAVELLER) {
        add('wereldreiziger', '✈️', 'Wereldreiziger', `Je plakte dit jaar Samu-stickers in ${ctx.stickerCountries} landen.`);
    }

    // ── Zeldzaam: bestuur (Bestuur + Board_Members in targetYear) ───
    const isCurrentBoard = ctx.currentCommittees.some((c) => c.azureGroupId === COMMITTEES.BESTUUR);
    if (ctx.wasBoardMemberInYear || isCurrentBoard) {
        add('bestuurslid', '🎩', 'Bestuurslid', `Jij zat in ${ctx.year} in het bestuur. Bedankt voor al je uren voor Salve Mundi!`);
    }

    // ── Aanmelden ───────────────────────────────────────────────────
    if (isUniqueLeader(leaderboards.firstSignupLeaders, ctx.userId, MIN_FIRST_SIGNUPS)) {
        add(
            'snelle-jelle',
            '🥇',
            'Snelle Jelle',
            `Niemand was zo vaak als eerste aangemeld als jij: ${times(leaderboards.firstSignupLeaders.max)} stond jouw naam bovenaan de lijst.`
        );
    }

    const delays = ctx.signups
        .map((s) => s.minutesAfterPublish)
        .filter((m): m is number => m !== null && m >= 0);
    if (delays.length >= MIN_SIGNUPS_EARLY_BIRD) {
        const avgHours = delays.reduce((sum, m) => sum + m, 0) / delays.length / 60;
        if (avgHours <= EARLY_BIRD_AVG_HOURS) {
            const shown = formatEarlyBirdDuration(avgHours);
            add(
                'early-bird',
                '🐦',
                'Early Bird',
                `Gemiddeld meldde je je binnen ${shown} na publicatie aan. De vroege vogel vangt het ticket.`
            );
        }
    }

    const fast = ctx.signups.filter(
        (s) => s.minutesAfterPublish !== null && s.minutesAfterPublish >= 0 && s.minutesAfterPublish <= FAST_SIGNUP_MINUTES
    ).length;
    if (fast > 0) {
        add(
            'binnen-5-minuten',
            '⚡',
            'Binnen 5 minuten',
            `${fast === 1 ? 'Eén keer' : `${fast} keer`} meldde je je aan binnen ${FAST_SIGNUP_MINUTES} minuten nadat een activiteit online kwam. Notificaties aan, zeker?`
        );
    }

    const lastMinute = ctx.signups.filter(
        (s) => s.minutesBeforeDeadline !== null && s.minutesBeforeDeadline >= 0 && s.minutesBeforeDeadline <= LAST_MINUTE_MINUTES
    ).length;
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

    // ── Commissies ──────────────────────────────────────────────────
    const currentCommitteesCount = new Set(ctx.currentCommittees.map((c) => c.name)).size;
    if (currentCommitteesCount >= MIN_COMMITTEES_CENTIPEDE) {
        add('duizendpoot', '🐛', 'Duizendpoot', `Je zit in ${currentCommitteesCount} commissies. Heb je er een paar armen bij gekregen?`);
    } else if (currentCommitteesCount >= MIN_COMMITTEES_TIGER) {
        add('commissietijger', '🐯', 'Commissietijger', `Je zit in ${currentCommitteesCount} commissies tegelijk. Waar haal je de tijd vandaan?`);
    }

    const visitedCommittees = myCommittees.size;
    if (visitedCommittees >= MIN_COMMITTEES_HOPPER) {
        add('commissie-hopper', '🧭', 'Commissie-hopper', `Je ging naar activiteiten van ${visitedCommittees} verschillende commissies.`);
    }

    // ── Stickers ────────────────────────────────────────────────────
    if (
        leaderboards.farthestStickerLeader.max > MIN_FARTHEST_STICKER_KM &&
        leaderboards.farthestStickerLeader.atMax === 1 &&
        leaderboards.farthestStickerLeader.topUserIds.includes(ctx.userId)
    ) {
        add(
            'verste-sticker',
            '🌍',
            'Verste Sticker van Samu',
            `Geen enkele Samu-sticker van ${ctx.year} hangt verder weg dan die van jou: ${Math.round(leaderboards.farthestStickerLeader.max).toLocaleString('nl-NL')} km van Fontys.`
        );
    }

    if (isUniqueLeader(leaderboards.neighbourhoodStickerLeader, ctx.userId, MIN_NEIGHBOURHOOD_STICKERS)) {
        add(
            'buurtbaas',
            '🧲',
            'Buurtbaas',
            `Niemand plakte zoveel stickers rond Fontys als jij: ${leaderboards.neighbourhoodStickerLeader.max} binnen ${NEIGHBOURHOOD_KM} km.`
        );
    }

    const lateStickers = ctx.stickers.filter((s) => s.hour !== null && s.hour >= 1 && s.hour < 5).length;
    if (lateStickers > 0) {
        add(
            'stickeren-3-uur',
            '🌃',
            "Stickeren om 3 uur 's nachts",
            `${lateStickers === 1 ? 'Eén sticker' : `${lateStickers} stickers`} plakte je midden in de nacht. Wat deed je daar eigenlijk?`
        );
    }

    if (leaderboards.pioneerCities > 0 || leaderboards.pioneerCountries > 0) {
        const parts = [
            leaderboards.pioneerCountries > 0
                ? `${leaderboards.pioneerCountries} ${leaderboards.pioneerCountries === 1 ? 'land' : 'landen'}`
                : null,
            leaderboards.pioneerCities > 0
                ? `${leaderboards.pioneerCities} ${leaderboards.pioneerCities === 1 ? 'stad' : 'steden'}`
                : null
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
        isFallback: !featured,
        others: ordered.slice(1)
    };
}
