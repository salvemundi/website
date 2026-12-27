import type { PaymentPollingStatus, PaymentStatus } from '@/shared/lib/payment-status';

export type { PaymentPollingStatus, PaymentStatus };

export const DEFAULT_PAYMENT_POLL_INTERVAL_MS = 3000;
export const DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS = 20;

const FINAL_PAYMENT_STATUSES: ReadonlySet<PaymentPollingStatus> = new Set([
    'paid',
    'failed',
    'expired',
    'canceled',
    'unauthorized',
]);

export function isFinalPaymentStatus(status: PaymentPollingStatus): boolean {
    return FINAL_PAYMENT_STATUSES.has(status);
}

export function shouldContinuePolling(
    status: PaymentPollingStatus,
    attempts: number,
    maxAttempts: number = DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS
): boolean {
    return status === 'open' && attempts < maxAttempts;
}

export function resolvePollOutcome(
    nextStatus: PaymentStatus,
    nextAttempts: number,
    maxAttempts: number = DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS
): PaymentPollingStatus {
    if (nextStatus === 'open' && nextAttempts >= maxAttempts) {
        return 'timeout';
    }
    return nextStatus;
}
