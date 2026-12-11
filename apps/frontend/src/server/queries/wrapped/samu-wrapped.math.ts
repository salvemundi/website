import { type SamuWrappedStats, type WrappedNamedCount } from '@/lib/wrapped/samu-wrapped.types';
import { TEAM_GROUP_IDS } from '@/shared/lib/permissions-config';

export const MIN_PARTICIPANTS_FOR_PERCENTILE = 10;
export const BULK_MIGRATION_WINDOW_SECONDS = 10;
export const BULK_MIGRATION_MIN_CLUSTER = 3;
/**
 * Aanmeldingen van vóór deze datum komen vrijwel allemaal uit de imports van 24 april en 8 juli 2026.
 * Hun created_at is het importmoment, niet het echte aanmeldmoment; ze tellen wel mee als activiteit,
 * maar niet voor tijdgebonden badges of snelste aanmelding.
 */
export const SIGNUP_TIMES_RELIABLE_FROM = '2026-07-09T00:00:00Z';

const SIGNUP_TIMES_RELIABLE_FROM_MS = Date.parse(SIGNUP_TIMES_RELIABLE_FROM);

/**
 * Geeft het spiegeladres tussen @lid.salvemundi.nl en @salvemundi.nl terug (of null voor andere domeinen).
 */
export function getAlternateSalveMundiEmail(email: string | null | undefined): string | null {
    const normalized = email?.trim().toLowerCase();
    if (!normalized) return null;
    if (normalized.endsWith('@lid.salvemundi.nl')) {
        return `${normalized.slice(0, -'@lid.salvemundi.nl'.length)}@salvemundi.nl`;
    }
    if (normalized.endsWith('@salvemundi.nl')) {
        return `${normalized.slice(0, -'@salvemundi.nl'.length)}@lid.salvemundi.nl`;
    }
    return null;
}

/**
 * Controleert of een aanmeld-timestamp betrouwbaar is (niet afkomstig uit de imports van vóór 9 juli 2026).
 */
export function isSignupTimeReliable(createdAt: Date | string | null | undefined): boolean {
    if (!createdAt) return false;
    const ms = createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
    if (Number.isNaN(ms)) return false;
    return ms >= SIGNUP_TIMES_RELIABLE_FROM_MS;
}

export const WRAPPED_SCORE_WEIGHTS = {
    activity: 1,
    pubCrawl: 1,
    trip: 3,
    sticker: 0.5,
    merchItem: 0.5,
    committee: 2,
    committeeLeader: 1,
    borrelbar: 1,
    introParticipant: 2,
    introLeader: 3
} as const;

export const WRAPPED_SCORE_CAPS = {
    stickerMaxPoints: 5,
    merchMaxPoints: 5
} as const;

export interface WrappedScoreInput {
    activities: number;
    pubCrawls: number;
    trips: number;
    stickers: number;
    merchItems: number;
    committees: number;
    committeeLeaders: number;
    borrelbarClaimed: boolean;
    introParticipated: boolean;
    introLeader: boolean;
}

export interface WrappedYearWindow {
    year: number;
    startDate: string;
    endDate: string;
    /** Laatste meegetelde datum (inclusief): min(vandaag in Europe/Amsterdam, YYYY-12-31) */
    effectiveEndDate: string;
    /** Exclusieve einddatum voor datumkolommen: effectiveEndDate + 1 dag */
    effectiveEndExclusive: string;
    isCurrentYear: boolean;
}

const DAY_MS = 86_400_000;
const MAX_SINGLE_PERIOD_DAYS = 370;
/** Digitale lidmaatschapstransacties startten in voorjaar 2021; originele_betaaldatum in aug 2023. */
export const MEMBERSHIP_TX_LOGGING_CUTOFF = '2021-06-30';
export const MEMBERSHIP_PROFILE_LOGGING_CUTOFF = '2023-08-31';

const amsterdamDateFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Amsterdam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

export function getAmsterdamDateString(now: Date = new Date()): string {
    return amsterdamDateFormatter.format(now);
}

/** In januari en februari kijken we terug op het vorige jaar (Europe/Amsterdam). */
export function getDefaultWrappedYear(now: Date = new Date()): number {
    const today = getAmsterdamDateString(now);
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    return month <= 2 ? year - 1 : year;
}

export function getYearWindow(year: number, now: Date = new Date()): WrappedYearWindow {
    const today = getAmsterdamDateString(now);
    const startDate = `${year}-01-01`;
    const endDate = `${year + 1}-01-01`;
    const yearLastDay = `${year}-12-31`;
    const effectiveEndDate = today < yearLastDay ? today : yearLastDay;
    const effectiveEndExclusive = fromDayNumber(toDayNumber(effectiveEndDate) + 1);
    const currentYear = Number(today.slice(0, 4));

    return {
        year,
        startDate,
        endDate,
        effectiveEndDate,
        effectiveEndExclusive,
        isCurrentYear: year === currentYear
    };
}

export function isWrappedCommittee(committee: {
    is_visible: boolean | null;
    azure_group_id: string | null;
}): boolean {
    if (committee.azure_group_id && TEAM_GROUP_IDS.includes(committee.azure_group_id)) {
        return false;
    }
    return committee.is_visible === true;
}

const ALLOWED_TRANSACTION_ENVS = new Set(['prod', 'production']);

/**
 * Strikt allowlist-filter voor transactie-omgevingen: alleen prod/production en legitieme
 * legacy NULL-rijen worden toegestaan (nooit acceptance/development/test).
 */
export function isAllowedTransactionEnvironment(environment: string | null | undefined): boolean {
    if (environment === null || environment === undefined || environment === '') return true;
    return ALLOWED_TRANSACTION_ENVS.has(environment.trim().toLowerCase());
}

/**
 * Controleert of een betaalde transactie gekoppeld is aan een actieve, niet-verwijderde
 * aanmelding/bestelling (voorkomt dat wees-testtransacties na ON DELETE SET NULL meetellen).
 */
export function hasValidLinkedSpendEntity(tx: {
    environment: string | null;
    hasValidEventSignup: boolean;
    hasValidPubCrawlSignup: boolean;
    hasValidTripSignup: boolean;
    hasValidWebshopPreorder: boolean;
}): boolean {
    if (!isAllowedTransactionEnvironment(tx.environment)) return false;
    return (
        tx.hasValidEventSignup ||
        tx.hasValidPubCrawlSignup ||
        tx.hasValidTripSignup ||
        tx.hasValidWebshopPreorder
    );
}

export function computeWrappedScore(input: WrappedScoreInput): number {
    const w = WRAPPED_SCORE_WEIGHTS;
    const stickerPoints = Math.min(WRAPPED_SCORE_CAPS.stickerMaxPoints, Math.max(0, input.stickers) * w.sticker);
    const merchPoints = Math.min(WRAPPED_SCORE_CAPS.merchMaxPoints, Math.max(0, input.merchItems) * w.merchItem);
    const introPoints = input.introLeader
        ? w.introLeader
        : input.introParticipated
            ? w.introParticipant
            : 0;

    return (
        Math.max(0, input.activities) * w.activity +
        Math.max(0, input.pubCrawls) * w.pubCrawl +
        Math.max(0, input.trips) * w.trip +
        stickerPoints +
        merchPoints +
        Math.max(0, input.committees) * w.committee +
        Math.max(0, input.committeeLeaders) * w.committeeLeader +
        (input.borrelbarClaimed ? w.borrelbar : 0) +
        introPoints
    );
}

/**
 * Eerlijke top-percentage berekening over actieve leden in het targetYear-cohort (score > 0).
 * rank = COUNT(score > myScore) + 1 (standaard competitie-ranking, straft gedeelde scores niet af).
 * Altijd teruggegeven voor iedereen met score > 0 zolang total >= minParticipants.
 */
export function computeTopPercent(
    myScore: number,
    cohortPositiveScores: readonly number[],
    minParticipants: number = MIN_PARTICIPANTS_FOR_PERCENTILE
): number | null {
    const positive = cohortPositiveScores.filter((s) => s > 0);
    if (myScore <= 0 || positive.length < minParticipants) {
        return null;
    }
    let strictlyHigher = 0;
    for (const score of positive) {
        if (score > myScore) strictlyHigher += 1;
    }
    const rank = strictlyHigher + 1;
    return Math.max(1, Math.min(100, Math.ceil((rank * 100) / positive.length)));
}

export function detectBulkMigratedEventIds(
    signups: readonly { eventId: number; secondsAfterPublish: number | null }[]
): Set<number> {
    const countsByEvent = new Map<number, number>();
    for (const s of signups) {
        if (
            s.secondsAfterPublish !== null &&
            s.secondsAfterPublish >= 0 &&
            s.secondsAfterPublish <= BULK_MIGRATION_WINDOW_SECONDS
        ) {
            countsByEvent.set(s.eventId, (countsByEvent.get(s.eventId) ?? 0) + 1);
        }
    }

    const migrated = new Set<number>();
    for (const [eventId, count] of countsByEvent) {
        if (count >= BULK_MIGRATION_MIN_CLUSTER) {
            migrated.add(eventId);
        }
    }
    return migrated;
}

export function computeLongestSignupRun(
    myEventIds: ReadonlySet<number>,
    yearEvents: readonly { id: number; name: string }[]
): { count: number; events: string[] } {
    if (myEventIds.size < 3) return { count: 0, events: [] };
    let best: string[] = [];
    let run: string[] = [];
    for (const ev of yearEvents) {
        if (myEventIds.has(ev.id)) {
            run.push(ev.name);
            if (run.length > best.length) {
                best = [...run];
            }
        } else if (run.length > 0) {
            run = [];
        }
    }
    return { count: best.length, events: best };
}

export function topOf(values: readonly string[]): WrappedNamedCount | null {
    const counts = new Map<string, number>();
    for (const v of values) {
        if (!v) continue;
        counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    let best: WrappedNamedCount | null = null;
    for (const [name, count] of counts) {
        if (!best || count > best.count) best = { name, count };
    }
    return best;
}

export function formatEarlyBirdDuration(avgHours: number): string {
    const minutes = Math.max(1, Math.round(avgHours * 60));
    if (minutes < 60) {
        return minutes === 1 ? '1 minuut' : `${minutes} minuten`;
    }
    const hours = Math.round(minutes / 60);
    return `${hours} uur`;
}

export interface ActivityAttendanceRow {
    eventId: number;
    name: string;
    date: string;
    endDate?: string | null;
    signupHour: number | null;
    minutesAfterPublish: number | null;
    minutesBeforeDeadline: number | null;
    checkedIn: boolean;
    committee: string | null;
}

export interface PhotographerAssignmentRow {
    eventId: number | null;
    name: string;
    date: string;
    endDate?: string | null;
    committee: string | null;
    status: string;
    assignedPhotographerUserId: string | null;
}

/**
 * Voegt betaalde event-aanmeldingen en goedgekeurde fotograaf-toewijzingen samen zonder dubbeltelling op eventId.
 * Alleen status === 'approved', eventId !== null en assignedPhotographerUserId === userId tellen mee.
 * Fotograaf-only events krijgen nooit aanmeldsnelheids- of aanmelduur-statistieken.
 */
export function mergeActivityAttendance(
    userId: string,
    signups: readonly ActivityAttendanceRow[],
    photographerAssignments: readonly PhotographerAssignmentRow[]
): { events: ActivityAttendanceRow[]; photographerCount: number } {
    const byEventId = new Map<number, ActivityAttendanceRow>();

    for (const row of signups) {
        const existing = byEventId.get(row.eventId);
        if (!existing) {
            byEventId.set(row.eventId, { ...row });
        } else if (row.checkedIn && !existing.checkedIn) {
            existing.checkedIn = true;
        }
    }

    const approvedPhotographerEventIds = new Set<number>();
    for (const assignment of photographerAssignments) {
        if (
            assignment.status !== 'approved' ||
            assignment.eventId === null ||
            assignment.assignedPhotographerUserId !== userId
        ) {
            continue;
        }
        approvedPhotographerEventIds.add(assignment.eventId);
        if (!byEventId.has(assignment.eventId)) {
            byEventId.set(assignment.eventId, {
                eventId: assignment.eventId,
                name: assignment.name,
                date: assignment.date,
                endDate: assignment.endDate ?? null,
                signupHour: null,
                minutesAfterPublish: null,
                minutesBeforeDeadline: null,
                checkedIn: false,
                committee: assignment.committee
            });
        }
    }

    const events = [...byEventId.values()].sort((a, b) => a.date.localeCompare(b.date));
    return { events, photographerCount: approvedPhotographerEventIds.size };
}

export interface WrappedDateRangeInput {
    startDate: string | null | undefined;
    endDate?: string | null | undefined;
}

export interface WrappedAttendanceDateSources {
    events: readonly WrappedDateRangeInput[];
    trips: readonly WrappedDateRangeInput[];
    pubCrawlDates: readonly (string | null | undefined)[];
    introDates: readonly (string | null | undefined)[];
    window: Pick<WrappedYearWindow, 'startDate' | 'effectiveEndDate'>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

function normalizeIsoDate(value: string | null | undefined): string | null {
    if (!value) return null;
    const trimmed = value.trim();
    if (!ISO_DATE_RE.test(trimmed)) return null;
    return trimmed.slice(0, 10);
}

/**
 * Verzamelt alle unieke fysieke Samu-aanwezigheidsdagen (YYYY-MM-DD, oplopend) binnen het jaarvenster:
 * activiteiten (incl. meerdaagse events zoals kampen), reizen, kroegentochten en Intro.
 * Valt bij ontbrekende of omgekeerde einddatums (endDate < startDate) terug op alleen startDate
 * en kapt elke dag af op [window.startDate, window.effectiveEndDate] (<= vandaag).
 */
export function collectWrappedAttendanceDates(input: WrappedAttendanceDateSources): string[] {
    const minDay = toDayNumber(input.window.startDate);
    const maxDay = toDayNumber(input.window.effectiveEndDate);
    if (maxDay < minDay) return [];

    const days = new Set<number>();

    const addRange = (startRaw: string | null | undefined, endRaw?: string | null | undefined): void => {
        const startIso = normalizeIsoDate(startRaw);
        if (!startIso) return;
        const startDay = toDayNumber(startIso);
        const endIso = normalizeIsoDate(endRaw);
        const parsedEndDay = endIso ? toDayNumber(endIso) : startDay;
        const endDay = parsedEndDay >= startDay ? parsedEndDay : startDay;

        const from = Math.max(startDay, minDay);
        const to = Math.min(endDay, maxDay);
        for (let d = from; d <= to; d += 1) {
            days.add(d);
        }
    };

    for (const ev of input.events) addRange(ev.startDate, ev.endDate);
    for (const trip of input.trips) addRange(trip.startDate, trip.endDate);
    for (const date of input.pubCrawlDates) addRange(date);
    for (const date of input.introDates) addRange(date);

    return [...days].sort((a, b) => a - b).map(fromDayNumber);
}

// ── Lidmaatschapsdagen ─────────────────────────────────────────────────────────

export function toDayNumber(date: string): number {
    return Math.floor(new Date(`${date.slice(0, 10)}T00:00:00Z`).getTime() / DAY_MS);
}

export function fromDayNumber(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function addYears(day: number, years: number): number {
    const d = new Date(day * DAY_MS);
    d.setUTCFullYear(d.getUTCFullYear() + years);
    return Math.floor(d.getTime() / DAY_MS);
}

export interface MembershipInput {
    /** Datums (YYYY-MM-DD) van betaalde lidmaatschapstransacties, oplopend */
    payments: string[];
    /** Statuswijzigingen uit membership_history, oplopend */
    history: { at: string; status: string | null }[];
    /** originele_betaaldatum (kan oorspronkelijke startdatum of laatste betaaldatum zijn) */
    lastPayment: string | null;
    expiry: string | null;
    /** Vroegste bestuursjaar uit Board_Members (optioneel, voor detectie van oudgedienden) */
    earliestBoardYear?: number | null;
}

function buildMergedMembershipPeriods(input: MembershipInput, cutoffDay: number): [number, number][] {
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
        const oneYearBeforeExpiry = addYears(end, -1);
        const lastPaymentDay = input.lastPayment ? toDayNumber(input.lastPayment) : null;

        // Voorkom dat een oude originele_betaaldatum (> 370 dagen voor expiry) pauzes opslokt.
        if (lastPaymentDay !== null && lastPaymentDay < end && end - lastPaymentDay <= MAX_SINGLE_PERIOD_DAYS) {
            periods.push([lastPaymentDay, end]);
        } else {
            periods.push([oneYearBeforeExpiry, end]);
            if (lastPaymentDay !== null && lastPaymentDay < oneYearBeforeExpiry && input.payments.length === 0) {
                periods.push([lastPaymentDay, Math.min(addYears(lastPaymentDay, 1), oneYearBeforeExpiry)]);
            }
        }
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
    if (activeSince !== null) periods.push([activeSince, cutoffDay]);

    const clipped = periods
        .map(([s, e]): [number, number] => [s, Math.min(e, cutoffDay)])
        .filter(([s, e]) => e > s)
        .sort((x, y) => x[0] - y[0]);

    const merged: [number, number][] = [];
    for (const [s, e] of clipped) {
        const last = merged.at(-1);
        if (last && s <= last[1]) last[1] = Math.max(last[1], e);
        else merged.push([s, e]);
    }
    return merged;
}

/**
 * Telt alleen de dagen waarop iemand echt lid was; periodes zonder lidmaatschap tellen niet mee.
 * Kapt af op min(vandaag in Europe/Amsterdam, einde van maxYear).
 */
export function computeMembershipDays(
    input: MembershipInput,
    now: Date = new Date(),
    maxYear?: number
): SamuWrappedStats['membership'] {
    const todayDay = toDayNumber(getAmsterdamDateString(now)) + 1;
    const cutoffDay = maxYear !== undefined
        ? Math.min(todayDay, toDayNumber(`${maxYear + 1}-01-01`))
        : todayDay;

    const merged = buildMergedMembershipPeriods(input, cutoffDay);
    if (merged.length === 0) {
        return { memberSince: null, daysMember: null, hadBreak: false, olderThanLogging: false };
    }

    const memberSince = fromDayNumber(merged[0][0]);
    const memberSinceYear = Number(memberSince.slice(0, 4));
    const hasEarlyTx = input.payments.some((p) => p.slice(0, 10) <= MEMBERSHIP_TX_LOGGING_CUTOFF);
    const hasLegacyProfileStart =
        input.payments.length === 0 &&
        input.lastPayment !== null &&
        input.lastPayment.slice(0, 10) <= MEMBERSHIP_PROFILE_LOGGING_CUTOFF;
    const hasOlderBoardHistory =
        input.earliestBoardYear !== null &&
        input.earliestBoardYear !== undefined &&
        input.earliestBoardYear < memberSinceYear;

    return {
        memberSince,
        daysMember: merged.reduce((sum, [s, e]) => sum + (e - s), 0),
        hadBreak: merged.length > 1,
        olderThanLogging: hasEarlyTx || hasLegacyProfileStart || hasOlderBoardHistory
    };
}
