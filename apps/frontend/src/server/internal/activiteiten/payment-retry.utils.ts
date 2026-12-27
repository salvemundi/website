export interface ActivityRetryEligibilityInput {
    paymentStatus: string | null;
    signupOwnerId: string | null;
    signupEmail: string | null;
    currentUserId: string | null;
    currentUserEmail: string | null;
    hasValidTransactionToken: boolean;
}

export type ActivityRetryEligibilityResult =
    | { allowed: true }
    | { allowed: false; error: string };

const NON_RETRYABLE_STATUSES = new Set(['paid', 'cancelled', 'canceled']);

export function evaluateActivityRetryEligibility(
    input: ActivityRetryEligibilityInput
): ActivityRetryEligibilityResult {
    const normalizedStatus = (input.paymentStatus ?? '').toLowerCase();

    if (normalizedStatus === 'paid') {
        return { allowed: false, error: 'Deze aanmelding is al betaald.' };
    }

    if (NON_RETRYABLE_STATUSES.has(normalizedStatus)) {
        return { allowed: false, error: 'Deze aanmelding is geannuleerd en kan niet opnieuw betaald worden.' };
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
