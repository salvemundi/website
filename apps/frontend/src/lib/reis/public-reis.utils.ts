import type { Trip, TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import { COMMITTEES } from '@salvemundi/validations/permissions';
import type { ActivitySelection } from './pricing';
import { parseSelectedOptions } from './trip-utils';

export type ReisPageState = 'no_trip' | 'closed' | 'open' | 'full_waitlist' | 'signed_up';

export interface ReisPageStateResult {
    state: ReisPageState;
    canSignUp: boolean;
    isFull: boolean;
    spotsLeft: number | null;
    isWaitingForDate: boolean;
}

export function resolveReisPageState(params: {
    nextTrip: Pick<Trip, 'max_participants' | 'registration_open' | 'registration_start_date' | 'allow_final_payments'> | null;
    isReisEnabled: boolean;
    participantsCount: number;
    userSignup: Pick<TripSignup, 'id' | 'status'> | null;
    now?: Date;
}): ReisPageStateResult {
    const { nextTrip, isReisEnabled, participantsCount, userSignup, now = new Date() } = params;

    if (!nextTrip) {
        return {
            state: 'no_trip',
            canSignUp: false,
            isFull: false,
            spotsLeft: null,
            isWaitingForDate: false,
        };
    }

    const registrationStartDate = nextTrip.registration_start_date
        ? new Date(nextTrip.registration_start_date)
        : null;
    const hasValidStartDate = Boolean(
        registrationStartDate && !Number.isNaN(registrationStartDate.getTime())
    );
    const registrationDateReached = Boolean(
        hasValidStartDate && registrationStartDate && now >= registrationStartDate
    );
    const isWaitingForDate = Boolean(
        hasValidStartDate && registrationStartDate && now < registrationStartDate
    );

    const canSignUp = Boolean(
        isReisEnabled &&
        !nextTrip.allow_final_payments &&
        (nextTrip.registration_open || registrationDateReached)
    );

    const maxParticipants =
        typeof nextTrip.max_participants === 'number' && nextTrip.max_participants > 0
            ? nextTrip.max_participants
            : null;
    const safeCount = Number.isFinite(participantsCount) && participantsCount > 0 ? Math.floor(participantsCount) : 0;
    const isFull = maxParticipants !== null && safeCount >= maxParticipants;
    const spotsLeft = maxParticipants !== null ? Math.max(0, maxParticipants - safeCount) : null;

    if (userSignup && userSignup.status !== 'cancelled') {
        return {
            state: 'signed_up',
            canSignUp,
            isFull,
            spotsLeft,
            isWaitingForDate,
        };
    }

    if (!canSignUp) {
        return {
            state: 'closed',
            canSignUp: false,
            isFull,
            spotsLeft,
            isWaitingForDate,
        };
    }

    if (isFull) {
        return {
            state: 'full_waitlist',
            canSignUp: true,
            isFull: true,
            spotsLeft: 0,
            isWaitingForDate: false,
        };
    }

    return {
        state: 'open',
        canSignUp: true,
        isFull: false,
        spotsLeft,
        isWaitingForDate: false,
    };
}

export function isSalveMundiEmail(email: string | null | undefined): boolean {
    if (!email) return false;
    const trimmed = email.trim().toLowerCase();
    const atIndex = trimmed.lastIndexOf('@');
    if (atIndex <= 0) return false;
    const localPart = trimmed.slice(0, atIndex);
    if (/\s/.test(localPart)) return false;
    const domain = trimmed.slice(atIndex + 1);
    return domain === 'salvemundi.nl' || domain === 'lid.salvemundi.nl';
}

export type PaymentPageAccessResult =
    | { action: 'allow' }
    | { action: 'waitlist' }
    | { action: 'already_paid' }
    | { action: 'redirect_final' }
    | { action: 'denied'; error: string };

export function evaluatePaymentPageAccess(params: {
    paymentType: 'deposit' | 'final';
    signup: {
        status: TripSignup['status'] | string | null | undefined;
        role: TripSignup['role'];
        deposit_paid: TripSignup['deposit_paid'];
        full_payment_paid: TripSignup['full_payment_paid'];
    };
    trip: Pick<Trip, 'allow_deposit_payments' | 'allow_final_payments'>;
}): PaymentPageAccessResult {
    const { paymentType, signup, trip } = params;

    if (signup.status === 'waitlist') {
        return { action: 'waitlist' };
    }

    if (signup.status === 'cancelled') {
        return { action: 'denied', error: 'Je aanmelding voor deze reis is geannuleerd.' };
    }

    if (signup.status === 'registered') {
        return {
            action: 'denied',
            error: 'Je aanmelding wordt nog beoordeeld door de Reiscommissie. Zodra je plek is bevestigd ontvang je een e-mail.',
        };
    }

    if (signup.status !== 'confirmed') {
        return {
            action: 'denied',
            error: 'Je aanmelding heeft op dit moment geen geldige status om deze pagina te openen.',
        };
    }

    if (paymentType === 'deposit') {
        if (signup.deposit_paid) {
            return { action: 'redirect_final' };
        }
        if (!trip.allow_deposit_payments && signup.role !== 'crew') {
            return {
                action: 'denied',
                error: 'De aanbetalingen zijn momenteel nog niet geopend voor deze reis. Je ontvangt een e-mail zodra je kunt betalen.',
            };
        }
        return { action: 'allow' };
    }

    if (signup.full_payment_paid) {
        return { action: 'already_paid' };
    }

    return { action: 'allow' };
}

export interface SelectedSignupActivityInput {
    trip_activity_id: number | null;
    selected_options?: unknown;
}

export function buildInitialActivitySelections(
    selectedRows: ReadonlyArray<SelectedSignupActivityInput>,
    activeActivities: ReadonlyArray<Pick<TripActivity, 'id'>>
): ActivitySelection[] {
    const activeIds = new Set(activeActivities.map((a) => a.id));
    const seen = new Set<number>();
    const result: ActivitySelection[] = [];

    for (const row of selectedRows) {
        const activityId = Number(row.trip_activity_id);
        if (!Number.isInteger(activityId) || activityId <= 0) continue;
        if (!activeIds.has(activityId) || seen.has(activityId)) continue;
        seen.add(activityId);
        result.push({
            activityId,
            options: parseSelectedOptions(row.selected_options),
        });
    }

    return result;
}

export interface PaymentSummaryLabels {
    dueLabel: string;
    showDepositDeduction: boolean;
}

export function getPaymentSummaryLabels(
    paymentType: 'deposit' | 'final',
    depositPaid: boolean
): PaymentSummaryLabels {
    if (paymentType === 'deposit') {
        return {
            dueLabel: 'Nu te voldoen (Aanbetaling)',
            showDepositDeduction: false,
        };
    }
    if (depositPaid) {
        return {
            dueLabel: 'Nu te voldoen (Restbetaling)',
            showDepositDeduction: true,
        };
    }
    return {
        dueLabel: 'Nu te voldoen (Volledige betaling, incl. aanbetaling)',
        showDepositDeduction: false,
    };
}

export function buildReisPaymentHref(
    paymentType: 'deposit' | 'final',
    options?: {
        signupId?: number;
        accessToken?: string;
        step?: 'groups';
    }
): string {
    const basePath =
        paymentType === 'deposit' ? '/reis/betalen/aanbetaling' : '/reis/betalen/restbetaling';
    const params = new URLSearchParams();
    const trimmedToken = options?.accessToken?.trim();

    if (trimmedToken && options?.signupId && Number.isInteger(options.signupId) && options.signupId > 0) {
        params.set('id', String(options.signupId));
    }
    if (options?.step === 'groups') {
        params.set('step', 'groups');
    }
    if (trimmedToken) {
        params.set('t', trimmedToken);
    }

    const query = params.toString();
    return query ? `${basePath}?${query}` : basePath;
}

export function buildLegacyActivityRedirectUrl(
    id: string | null | undefined,
    token?: string | null
): string {
    const trimmedId = (id ?? '').trim();
    if (!/^\d+$/.test(trimmedId) || Number(trimmedId) <= 0) {
        return '/reis';
    }

    const trimmedToken = (token ?? '').trim();
    if (trimmedToken.length > 0 && !/\s/.test(trimmedToken)) {
        return `/reis/betalen/restbetaling?id=${trimmedId}&t=${encodeURIComponent(trimmedToken)}`;
    }

    return `/reis/betalen/restbetaling?id=${trimmedId}`;
}

export type CrewDiscountDisplayMode = 'hidden' | 'eligible' | 'teaser';

export function resolveTripCrewDiscountDisplay(params: {
    isLoggedIn: boolean;
    committees: ReadonlyArray<{ azure_group_id?: string | null }> | null | undefined;
    crewDiscount: number | string | null | undefined;
}): CrewDiscountDisplayMode {
    if (!params.isLoggedIn) return 'hidden';
    const numericDiscount = Number(params.crewDiscount ?? 0);
    if (!Number.isFinite(numericDiscount) || numericDiscount <= 0) return 'hidden';
    if (params.committees && params.committees.some((c) => c.azure_group_id === COMMITTEES.REIS)) {
        return 'eligible';
    }
    return 'teaser';
}
