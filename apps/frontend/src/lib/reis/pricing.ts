import type { Trip, TripActivity } from '@salvemundi/validations';

export interface TripPricingResult {
    base: number;
    discount: number;
    actPrice: number;
    total: number;
    deposit: number;
    remaining: number;
    toPayNow: number;
    depositPaid: boolean;
    isFullPayment: boolean;
}

export interface ActivitySelection {
    activityId: number;
    options: Record<string, boolean>;
}

function roundNonNegativeCents(value: number): number {
    if (!Number.isFinite(value) || value <= 0) {
        return 0;
    }
    const rounded = Math.round(value * 100) / 100;
    return rounded <= 0 ? 0 : rounded;
}

export function formatTripCurrency(amount: number): string {
    return new Intl.NumberFormat('nl-NL', {
        style: 'currency',
        currency: 'EUR',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(roundNonNegativeCents(amount));
}

export function calculateTripPricing(
    trip: Trip,
    userRole: string | null | undefined,
    activitySelections: ActivitySelection[],
    allActivities: TripActivity[],
    paymentType: 'deposit' | 'final',
    depositPaid = true
): TripPricingResult {
    const base = roundNonNegativeCents(Number(trip.base_price || 0));
    const discount = userRole === 'crew' ? roundNonNegativeCents(Number(trip.crew_discount || 0)) : 0;

    const actPrice = roundNonNegativeCents(
        activitySelections.reduce((sum, sel) => {
            const activity = allActivities.find((a) => a.id === sel.activityId);
            if (!activity) return sum;

            let total = Number(activity.price || 0);

            if (activity.options && Array.isArray(activity.options)) {
                const optionsMap = new Map(Object.entries(sel.options));
                activity.options.forEach((opt) => {
                    const optId = opt.id;
                    if (optId && optionsMap.get(optId)) {
                        total += Number(opt.price || 0);
                    }
                });
            }
            return sum + total;
        }, 0)
    );

    const total = roundNonNegativeCents(base - discount + actPrice);
    const deposit = roundNonNegativeCents(Number(trip.deposit_amount || 0));
    const isFullPayment = paymentType === 'final' && !depositPaid;
    const remaining = depositPaid ? roundNonNegativeCents(total - deposit) : total;
    const toPayNow = paymentType === 'deposit' ? deposit : remaining;

    return {
        base,
        discount,
        actPrice,
        total,
        deposit,
        remaining,
        toPayNow,
        depositPaid,
        isFullPayment,
    };
}
