import { isActivityPast, isDeadlinePassed } from '@/shared/lib/utils/date';

export const ACTIVITY_SIGNUP_THRESHOLD = 5;
export const INTRO_SIGNUP_THRESHOLD = 10;
export const MEMBERSHIP_STANDARD_PRICE = 20;
export const PAYBACK_MIN_UPCOMING_DISCOUNT_EVENTS = 4;
export const PAYBACK_MAX_ITEMS = 6;

export type SignupCounterThresholdType = 'count' | 'percentage';

export interface SignupCounterOptions {
    showSignupCounter?: boolean | null;
    thresholdType?: SignupCounterThresholdType | string | null;
    thresholdValue?: number | null;
    isPastOrClosed?: boolean;
}

export interface MemberDiscountOptions {
    isActiveMember?: boolean;
    isPastOrClosed?: boolean;
}

export interface PublicIntroStatus {
    studentSignupsOpen: boolean;
    signupCount: number;
    startDate: string | null;
}

export interface MemberDiscountInfo {
    memberPrice: number;
    nonMemberPrice: number;
    savings: number;
    label: string;
    priceComparisonLabel: string;
}

export interface HeroActivityCandidate {
    id: number | string;
    name: string;
    custom_url?: string | null;
    event_date: string;
    event_date_end?: string | null;
    event_time?: string | null;
    event_time_end?: string | null;
    registration_deadline?: string | null;
    price_members?: number | string | null;
    price_non_members?: number | string | null;
    only_members?: boolean;
    max_sign_ups?: number | null;
    signup_count?: number | null;
    show_signup_counter?: boolean | null;
    signup_counter_threshold_type?: SignupCounterThresholdType | string | null;
    signup_counter_threshold_value?: number | null;
}

export type HeroGuestResolution =
    | {
        mode: 'intro';
        startDate: string | null;
        daysUntilStart: number | null;
        signupCountLabel: string | null;
    }
    | {
        mode: 'activity';
        activity: HeroActivityCandidate;
        discount: MemberDiscountInfo | null;
        socialProof: string | null;
        hasSkippedEarlierEvent: boolean;
    }
    | {
        mode: 'fallback';
    };

export interface RawPaybackEvent {
    id: number | string;
    name: string;
    event_date: string;
    event_date_end?: string | null;
    price_members: number | string;
    price_non_members: number | string;
    only_members: boolean;
    custom_url?: string | null;
}

export interface PaybackActivityItem {
    id: string;
    name: string;
    eventDate: string;
    priceMembers: number;
    priceNonMembers: number;
    onlyMembers: boolean;
    savings: number | null;
    isPast: boolean;
}

export interface PaybackSummary {
    targetAmount: number;
    totalSavings: number;
    remainingAmount: number;
    progressPercent: number;
    isEarnedBack: boolean;
    selectedCount: number;
    selectedOnlyMembersCount: number;
}

function roundCurrency(value: number): number {
    return Math.round(value * 100) / 100;
}

export function formatEuroAmount(amount: number): string {
    const rounded = roundCurrency(Math.max(0, amount));
    if (Number.isInteger(rounded)) {
        return `€${rounded}`;
    }
    return `€${rounded.toFixed(2).replace('.', ',')}`;
}

export function isActivityClosedOrPast(
    activity: {
        event_date: string;
        event_date_end?: string | null;
        event_time?: string | null;
        event_time_end?: string | null;
        registration_deadline?: string | Date | null;
    },
    now: Date = new Date()
): boolean {
    return isActivityPast(activity, now) || isDeadlinePassed(activity.registration_deadline, now);
}

export function getActivitySocialProof(
    signupCount?: number | null,
    maxSignUps?: number | null,
    options?: SignupCounterOptions
): string | null {
    if (options?.isPastOrClosed) {
        return null;
    }

    if (options?.showSignupCounter === false) {
        return null;
    }

    if (typeof signupCount !== 'number' || !Number.isFinite(signupCount) || signupCount < 0) {
        return null;
    }

    const safeCount = Math.floor(signupCount);
    const hasCapacity = typeof maxSignUps === 'number' && Number.isFinite(maxSignUps) && maxSignUps > 0;
    const safeMax = hasCapacity ? Math.floor(maxSignUps) : null;

    if (safeMax !== null && safeCount >= safeMax) {
        return 'Vol';
    }

    const thresholdType = options?.thresholdType === 'percentage' ? 'percentage' : 'count';
    const rawThresholdValue = options?.thresholdValue;
    const hasValidThresholdValue =
        typeof rawThresholdValue === 'number' &&
        Number.isFinite(rawThresholdValue) &&
        rawThresholdValue >= 1;

    if (
        thresholdType === 'percentage' &&
        safeMax !== null &&
        hasValidThresholdValue &&
        rawThresholdValue <= 100
    ) {
        const fillPercent = (safeCount / safeMax) * 100;
        if (fillPercent < rawThresholdValue) {
            return null;
        }
    } else {
        const minCount =
            thresholdType === 'count' && hasValidThresholdValue
                ? Math.floor(rawThresholdValue)
                : ACTIVITY_SIGNUP_THRESHOLD;
        if (safeCount < minCount) {
            return null;
        }
    }

    if (safeMax !== null) {
        const remaining = Math.max(0, safeMax - safeCount);
        return `Nog ${remaining} van ${safeMax} plekken`;
    }

    return `${safeCount} aanmeldingen`;
}

export function formatSignupCounterPreview(params: {
    maxSignUps?: number | null;
    thresholdType?: SignupCounterThresholdType | null;
    thresholdValue?: number | null;
}): string {
    const rawMax = params.maxSignUps;
    const safeMax =
        typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
            ? Math.floor(rawMax)
            : null;
    const rawValue = params.thresholdValue;
    const safeValue =
        typeof rawValue === 'number' && Number.isFinite(rawValue) && rawValue >= 1
            ? Math.floor(rawValue)
            : null;

    if (params.thresholdType === 'percentage' && safeMax !== null && safeValue !== null && safeValue <= 100) {
        const requiredCount = Math.max(1, Math.ceil((safeMax * safeValue) / 100));
        return `Zichtbaar vanaf ${requiredCount} van de ${safeMax} aanmeldingen (${safeValue}%)`;
    }

    const count =
        params.thresholdType !== 'percentage' && safeValue !== null
            ? safeValue
            : ACTIVITY_SIGNUP_THRESHOLD;

    return `Zichtbaar vanaf ${count} ${count === 1 ? 'aanmelding' : 'aanmeldingen'}`;
}

export function getIntroSocialProof(signupCount?: number | null): string | null {
    if (typeof signupCount !== 'number' || !Number.isFinite(signupCount) || signupCount < INTRO_SIGNUP_THRESHOLD) {
        return null;
    }
    return `${Math.floor(signupCount)} eerstejaars gaan al mee`;
}

export function getDaysUntilDate(dateStr?: string | null, now: Date = new Date()): number | null {
    if (!dateStr) return null;
    const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;

    const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const diffDays = Math.ceil((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
    return diffDays >= 0 ? diffDays : null;
}

export function getMemberDiscountInfo(
    priceMembers?: number | string | null,
    priceNonMembers?: number | string | null,
    onlyMembers: boolean = false,
    options?: MemberDiscountOptions
): MemberDiscountInfo | null {
    if (onlyMembers || options?.isActiveMember || options?.isPastOrClosed) {
        return null;
    }

    const memberPrice = Number(priceMembers ?? 0);
    const nonMemberPrice = Number(priceNonMembers ?? 0);
    if (!Number.isFinite(memberPrice) || !Number.isFinite(nonMemberPrice)) {
        return null;
    }
    if (nonMemberPrice <= memberPrice) {
        return null;
    }

    const savings = roundCurrency(nonMemberPrice - memberPrice);
    if (savings <= 0) return null;

    const memberLabel = memberPrice === 0 ? 'gratis' : formatEuroAmount(memberPrice);
    return {
        memberPrice: roundCurrency(memberPrice),
        nonMemberPrice: roundCurrency(nonMemberPrice),
        savings,
        label: `${formatEuroAmount(savings)} goedkoper als lid`,
        priceComparisonLabel: `Leden ${memberLabel} · Niet-leden ${formatEuroAmount(nonMemberPrice)}`,
    };
}

function isGuestSafePublicEvent(event: HeroActivityCandidate): boolean {
    if (event.only_members) return false;
    if (event.custom_url === '/reis') return false;
    if (String(event.id).startsWith('trip-')) return false;
    return true;
}

export function resolveHeroGuestState(params: {
    intro: PublicIntroStatus;
    upcomingEvents: HeroActivityCandidate[];
    now?: Date;
}): HeroGuestResolution {
    const now = params.now ?? new Date();

    if (params.intro.studentSignupsOpen) {
        return {
            mode: 'intro',
            startDate: params.intro.startDate,
            daysUntilStart: getDaysUntilDate(params.intro.startDate, now),
            signupCountLabel: getIntroSocialProof(params.intro.signupCount),
        };
    }

    const upcomingNonPast = params.upcomingEvents.filter((event) => !isActivityPast(event, now));
    const publicUpcoming = upcomingNonPast.filter(
        (event) => isGuestSafePublicEvent(event) && !isActivityClosedOrPast(event, now)
    );

    const chosenEvent = publicUpcoming.at(0) ?? null;
    if (!chosenEvent) {
        return { mode: 'fallback' };
    }

    const earliestUpcoming = upcomingNonPast.at(0) ?? null;
    const hasSkippedEarlierEvent =
        earliestUpcoming !== null && String(earliestUpcoming.id) !== String(chosenEvent.id);

    return {
        mode: 'activity',
        activity: chosenEvent,
        discount: getMemberDiscountInfo(
            chosenEvent.price_members,
            chosenEvent.price_non_members,
            chosenEvent.only_members
        ),
        socialProof: getActivitySocialProof(chosenEvent.signup_count, chosenEvent.max_sign_ups, {
            showSignupCounter: chosenEvent.show_signup_counter,
            thresholdType: chosenEvent.signup_counter_threshold_type,
            thresholdValue: chosenEvent.signup_counter_threshold_value,
        }),
        hasSkippedEarlierEvent,
    };
}

export function getAcademicYearStartIso(now: Date = new Date()): string {
    const year = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    return `${year}-08-01`;
}

export function selectPaybackActivities(
    events: RawPaybackEvent[],
    now: Date = new Date(),
    maxItems: number = PAYBACK_MAX_ITEMS
): PaybackActivityItem[] {
    const academicYearStart = getAcademicYearStartIso(now);

    const normalized: PaybackActivityItem[] = events
        .filter((event) => event.custom_url !== '/reis' && !String(event.id).startsWith('trip-'))
        .map((event) => {
            const memberPrice = Number(event.price_members);
            const nonMemberPrice = Number(event.price_non_members);
            const safeMemberPrice = Number.isFinite(memberPrice) ? roundCurrency(Math.max(0, memberPrice)) : 0;
            const safeNonMemberPrice = Number.isFinite(nonMemberPrice) ? roundCurrency(Math.max(0, nonMemberPrice)) : 0;
            const isPast = isActivityPast(event, now);
            const hasRealDiscount = !event.only_members && safeNonMemberPrice > safeMemberPrice;

            return {
                id: String(event.id),
                name: event.name,
                eventDate: event.event_date,
                priceMembers: safeMemberPrice,
                priceNonMembers: safeNonMemberPrice,
                onlyMembers: Boolean(event.only_members),
                savings: hasRealDiscount ? roundCurrency(safeNonMemberPrice - safeMemberPrice) : null,
                isPast,
            };
        });

    const upcomingDiscount = normalized
        .filter((item) => !item.isPast && !item.onlyMembers && item.savings !== null && item.savings > 0)
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    const upcomingOnlyMembers = normalized
        .filter((item) => !item.isPast && item.onlyMembers)
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    const selected: PaybackActivityItem[] = [...upcomingDiscount.slice(0, maxItems)];

    if (upcomingDiscount.length < PAYBACK_MIN_UPCOMING_DISCOUNT_EVENTS && selected.length < maxItems) {
        const pastDiscountThisYear = normalized
            .filter(
                (item) =>
                    item.isPast &&
                    !item.onlyMembers &&
                    item.savings !== null &&
                    item.savings > 0 &&
                    item.eventDate.slice(0, 10) >= academicYearStart
            )
            .sort((a, b) => b.eventDate.localeCompare(a.eventDate));

        for (const item of pastDiscountThisYear) {
            if (selected.length >= maxItems) break;
            selected.push(item);
        }
    }

    if (selected.length < maxItems) {
        for (const item of upcomingOnlyMembers) {
            if (selected.length >= maxItems) break;
            selected.push(item);
        }
    }

    return selected;
}

export function calculatePaybackSummary(
    items: PaybackActivityItem[],
    selectedIds: Iterable<string>
): PaybackSummary {
    const selectedSet = new Set(selectedIds);
    const targetAmount = MEMBERSHIP_STANDARD_PRICE;

    let totalSavings = 0;
    let selectedCount = 0;
    let selectedOnlyMembersCount = 0;

    for (const item of items) {
        if (!selectedSet.has(item.id)) continue;
        selectedCount += 1;

        if (item.onlyMembers) {
            selectedOnlyMembersCount += 1;
            continue;
        }

        if (item.savings !== null && item.savings > 0) {
            totalSavings += item.savings;
        }
    }

    const roundedSavings = roundCurrency(totalSavings);
    const remainingAmount = roundCurrency(Math.max(0, targetAmount - roundedSavings));
    const progressPercent = Math.min(100, Math.round((roundedSavings / targetAmount) * 100));

    return {
        targetAmount,
        totalSavings: roundedSavings,
        remainingAmount,
        progressPercent,
        isEarnedBack: roundedSavings >= targetAmount,
        selectedCount,
        selectedOnlyMembersCount,
    };
}
