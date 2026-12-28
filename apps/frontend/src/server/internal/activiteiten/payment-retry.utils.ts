import { ACTIVE_CHECKOUT_PENDING_WINDOW_MINUTES } from '@salvemundi/db/payment-visibility';

export interface ActivityRetryEligibilityInput {
    paymentStatus: string | null;
    signupOwnerId: string | null;
    signupEmail: string | null;
    currentUserId: string | null;
    currentUserEmail: string | null;
    hasValidTransactionToken: boolean;
    createdAt?: string | Date | null;
    isPast?: boolean;
    isDeadlinePassed?: boolean;
    now?: Date;
    pendingWindowMinutes?: number;
}

export type ActivityRetryEligibilityResult =
    | { allowed: true }
    | { allowed: false; error: string };

export function isOpenAttemptExpired(
    createdAt: string | Date | null | undefined,
    now: Date = new Date(),
    pendingWindowMinutes: number = ACTIVE_CHECKOUT_PENDING_WINDOW_MINUTES
): boolean {
    if (!createdAt) return false;
    const createdMs = createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
    if (!Number.isFinite(createdMs)) return false;
    return now.getTime() - createdMs > pendingWindowMinutes * 60 * 1000;
}

export function evaluateActivityRetryEligibility(
    input: ActivityRetryEligibilityInput
): ActivityRetryEligibilityResult {
    const normalizedStatus = (input.paymentStatus ?? '').toLowerCase();

    if (normalizedStatus === 'paid') {
        return { allowed: false, error: 'Deze aanmelding is al betaald.' };
    }

    if (normalizedStatus !== 'open') {
        return {
            allowed: false,
            error: 'Deze betaalpoging is verlopen of geannuleerd. Schrijf je opnieuw in.',
        };
    }

    if (input.isPast) {
        return { allowed: false, error: 'Deze activiteit heeft al plaatsgevonden.' };
    }

    if (input.isDeadlinePassed) {
        return { allowed: false, error: 'De inschrijfdeadline voor deze activiteit is verstreken.' };
    }

    if (
        isOpenAttemptExpired(
            input.createdAt,
            input.now,
            input.pendingWindowMinutes
        )
    ) {
        return {
            allowed: false,
            error: 'Deze betaalpoging is verlopen. Schrijf je opnieuw in.',
        };
    }

    const isOwnerById = Boolean(
        input.currentUserId &&
        input.signupOwnerId &&
        input.currentUserId === input.signupOwnerId
    );

    const isOwnerByEmail = Boolean(
        !input.signupOwnerId &&
        input.currentUserEmail &&
        input.signupEmail &&
        input.currentUserEmail.toLowerCase() === input.signupEmail.toLowerCase()
    );

    if (!isOwnerById && !isOwnerByEmail && !input.hasValidTransactionToken) {
        return { allowed: false, error: 'Niet geautoriseerd om deze betaling opnieuw te starten.' };
    }

    return { allowed: true };
}

export function resolveActivityRetryPrice(params: {
    isMember: boolean;
    priceMembers: string | number | null | undefined;
    priceNonMembers: string | number | null | undefined;
}): number {
    const raw = params.isMember ? params.priceMembers : params.priceNonMembers;
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}
