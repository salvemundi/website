export type PaymentStatus =
    | 'open'
    | 'paid'
    | 'failed'
    | 'expired'
    | 'canceled'
    | 'unauthorized'
    | 'error';

export type PaymentPollingStatus = PaymentStatus | 'timeout';

export type PaymentErrorReason = 'invalid_reference' | 'not_found' | 'unauthorized';

export type FinanceTransactionStatus = 'open' | 'paid' | 'failed' | 'expired' | 'canceled';

export function parseFinanceTransactionStatus(raw: unknown): FinanceTransactionStatus | null {
    if (typeof raw !== 'string') return null;
    switch (raw.trim().toLowerCase()) {
        case 'open':
            return 'open';
        case 'paid':
            return 'paid';
        case 'failed':
            return 'failed';
        case 'expired':
            return 'expired';
        case 'canceled':
        case 'cancelled':
            return 'canceled';
        default:
            return null;
    }
}
