import { type EventSignup } from '@salvemundi/validations/schema/activity.zod';
import { type PubCrawlSignup } from '@salvemundi/validations/schema/pub-crawl.zod';
import { type TripSignup } from '@salvemundi/validations/schema/trip.zod';
import { type EnrichedPubCrawlSignup } from '@/server/internal/kroegentocht/kroegentocht-types';
import { type PaymentStatus, type SignupStatusResult } from '@/server/actions/events/status/types';
import { parseFinanceTransactionStatus } from '@/shared/lib/payment-status';
import { type EnrichedUser } from '@/types/auth';
import { canAccess } from '@/shared/lib/permissions';
import { tokensMatchConstantTime } from '@/server/security/token-compare';

export { tokensMatchConstantTime };

export interface FinanceStatusPayload {
    payment_status?: PaymentStatus;
    product_type?: string;
    signup_id?: number | string;
    registration?: number | string;
    trip_signup?: number | string;
    pub_crawl_signup?: number | string;
}

export interface TransactionLookupRow {
    payment_status: string | null;
    product_type: string;
    registration: number | null;
    pub_crawl_signup: number | null;
    trip_signup: number | null;
    mollie_id: string | null;
    access_token: string | null;
    transaction_id: string | null;
}

export interface SignupStatusSessionUser {
    id?: string | null;
    email?: string | null;
    committees?: EnrichedUser['committees'] | null;
}

export interface SignupStatusDeps {
    isValidToken: (token: string) => boolean;
    fetchFinanceStatus: (token: string) => Promise<FinanceStatusPayload | null>;
    findTransactionByToken: (token: string) => Promise<TransactionLookupRow | null>;
    fetchEventSignupById: (id: number) => Promise<EventSignup | null>;
    fetchPubCrawlSignupById: (id: number) => Promise<EnrichedPubCrawlSignup | null>;
    fetchTripSignupById: (id: number) => Promise<TripSignup | null>;
    getSessionUser: () => Promise<SignupStatusSessionUser | null>;
}

export function isAuthorizedSignupUser(
    user: SignupStatusSessionUser | null | undefined,
    signup: { directus_relations?: string | null; email?: string | null; participant_email?: string | null }
): boolean {
    if (!user) return false;
    if (canAccess(user.committees ?? undefined, 'commissies')) return true;
    if (user.id && signup.directus_relations && signup.directus_relations === user.id) return true;
    const signupEmail = signup.participant_email ?? signup.email;
    if (user.email && signupEmail && signupEmail.toLowerCase() === user.email.toLowerCase()) {
        return true;
    }
    return false;
}

function transactionMatchesToken(trans: TransactionLookupRow | null, token: string): boolean {
    if (!trans) return false;
    return (
        tokensMatchConstantTime(trans.mollie_id, token) ||
        tokensMatchConstantTime(trans.access_token, token) ||
        tokensMatchConstantTime(trans.transaction_id, token)
    );
}

function financeDataMatchesSignupId(
    financeData: FinanceStatusPayload | null,
    kind: 'event' | 'pub_crawl' | 'trip',
    signupId: number
): boolean {
    if (!financeData) return false;
    const candidate =
        kind === 'event'
            ? (financeData.registration ?? financeData.signup_id)
            : kind === 'pub_crawl'
                ? (financeData.pub_crawl_signup ?? financeData.signup_id)
                : (financeData.trip_signup ?? financeData.signup_id);
    return candidate !== undefined && Number(candidate) === signupId;
}

function transactionMatchesSignupId(
    trans: TransactionLookupRow | null,
    token: string,
    kind: 'event' | 'pub_crawl' | 'trip',
    signupId: number
): boolean {
    if (!trans || !transactionMatchesToken(trans, token)) return false;
    if (kind === 'event') return trans.registration === signupId;
    if (kind === 'pub_crawl') return trans.pub_crawl_signup === signupId;
    return trans.trip_signup === signupId;
}

function toCanonicalSignupStatus(raw: string | null | undefined, fallback: PaymentStatus): PaymentStatus {
    if (!raw) return fallback;
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'pending') return 'open';
    return parseFinanceTransactionStatus(normalized) ?? fallback;
}

export async function resolveSignupStatus(
    id: string | undefined,
    transactionId: string | undefined,
    deps: SignupStatusDeps
): Promise<SignupStatusResult> {
    const cleanId = id?.trim() || undefined;
    const cleanToken = transactionId?.trim() || undefined;

    if (cleanToken && !deps.isValidToken(cleanToken)) {
        return { status: 'error', errorType: 'INVALID_ID' };
    }
    if (cleanId && !/^\d+$/.test(cleanId)) {
        return { status: 'error', errorType: 'INVALID_ID' };
    }
    if (!cleanId && !cleanToken) {
        return { status: 'error', errorType: 'INVALID_ID' };
    }

    let paymentStatus: PaymentStatus = 'open';
    let financeData: FinanceStatusPayload | null = null;
    let transRow: TransactionLookupRow | null = null;

    if (cleanToken) {
        financeData = await deps.fetchFinanceStatus(cleanToken);
        const financeStatus = parseFinanceTransactionStatus(financeData?.payment_status);
        if (financeStatus) {
            paymentStatus = financeStatus;
        }
        transRow = await deps.findTransactionByToken(cleanToken);
        if (transRow && !transactionMatchesToken(transRow, cleanToken)) {
            transRow = null;
        }
        if (!financeData && transRow?.payment_status) {
            paymentStatus = toCanonicalSignupStatus(transRow.payment_status, paymentStatus);
        }
    }

    if (cleanId) {
        const signupId = Number.parseInt(cleanId, 10);
        let cachedUser: SignupStatusSessionUser | null | undefined;
        const getUser = async (): Promise<SignupStatusSessionUser | null> => {
            if (cachedUser === undefined) {
                cachedUser = await deps.getSessionUser();
            }
            return cachedUser;
        };

        const eventSignup = await deps.fetchEventSignupById(signupId);
        if (eventSignup) {
            const hasValidToken = Boolean(
                cleanToken && (
                    tokensMatchConstantTime(eventSignup.qr_token, cleanToken) ||
                    transactionMatchesSignupId(transRow, cleanToken, 'event', signupId) ||
                    financeDataMatchesSignupId(financeData, 'event', signupId)
                )
            );
            if (hasValidToken || isAuthorizedSignupUser(await getUser(), eventSignup)) {
                const dbStatus = toCanonicalSignupStatus(eventSignup.payment_status, 'open');
                const status: PaymentStatus = dbStatus !== 'open' ? dbStatus : paymentStatus;
                return { status, signup: eventSignup };
            }
            return { status: 'unauthorized' };
        }

        const krotoSignup = await deps.fetchPubCrawlSignupById(signupId);
        if (krotoSignup) {
            const hasValidToken = Boolean(
                cleanToken && (
                    krotoSignup.tickets?.some(t => tokensMatchConstantTime(t.qr_token, cleanToken)) ||
                    transactionMatchesSignupId(transRow, cleanToken, 'pub_crawl', signupId) ||
                    financeDataMatchesSignupId(financeData, 'pub_crawl', signupId)
                )
            );
            if (hasValidToken || isAuthorizedSignupUser(await getUser(), krotoSignup)) {
                const dbStatus = toCanonicalSignupStatus(krotoSignup.payment_status, 'open');
                const status: PaymentStatus = dbStatus !== 'open' ? dbStatus : paymentStatus;
                return { status, signup: krotoSignup as unknown as PubCrawlSignup };
            }
            return { status: 'unauthorized' };
        }

        const tripSignup = await deps.fetchTripSignupById(signupId);
        if (tripSignup) {
            const hasValidToken = Boolean(
                cleanToken && (
                    tokensMatchConstantTime(tripSignup.access_token, cleanToken) ||
                    transactionMatchesSignupId(transRow, cleanToken, 'trip', signupId) ||
                    financeDataMatchesSignupId(financeData, 'trip', signupId)
                )
            );
            if (hasValidToken || isAuthorizedSignupUser(await getUser(), tripSignup)) {
                const status: PaymentStatus = (tripSignup.deposit_paid || tripSignup.full_payment_paid) ? 'paid' : paymentStatus;
                return { status, signup: tripSignup, isTrip: true };
            }
            return { status: 'unauthorized' };
        }

        return { status: 'unauthorized' };
    }

    if (financeData) {
        const regId = financeData.registration ?? financeData.signup_id;
        if (financeData.product_type !== 'membership' && regId && /^\d+$/.test(String(regId))) {
            const eventSignup = await deps.fetchEventSignupById(Number(regId));
            if (eventSignup) {
                const dbStatus = toCanonicalSignupStatus(eventSignup.payment_status, 'open');
                const status: PaymentStatus = dbStatus !== 'open' ? dbStatus : paymentStatus;
                return { status, signup: eventSignup };
            }
        }
        return {
            status: parseFinanceTransactionStatus(financeData.payment_status) ?? 'open',
            isMembership: financeData.product_type === 'membership',
            signup: {
                id: financeData.signup_id ?? financeData.registration ?? financeData.trip_signup ?? financeData.pub_crawl_signup ?? null
            }
        };
    }

    if (transRow) {
        if (transRow.product_type !== 'membership' && transRow.registration) {
            const eventSignup = await deps.fetchEventSignupById(transRow.registration);
            if (eventSignup) {
                const dbStatus = toCanonicalSignupStatus(eventSignup.payment_status, 'open');
                const status: PaymentStatus = dbStatus !== 'open' ? dbStatus : paymentStatus;
                return { status, signup: eventSignup };
            }
        }
        return {
            status: toCanonicalSignupStatus(transRow.payment_status, 'open'),
            isMembership: transRow.product_type === 'membership',
            signup: { id: transRow.registration ?? transRow.pub_crawl_signup ?? transRow.trip_signup ?? null }
        };
    }

    return { status: paymentStatus };
}
