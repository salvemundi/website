import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_PAYMENT_POLL_INTERVAL_MS,
    DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS,
    isFinalPaymentStatus,
    resolvePollOutcome,
    shouldContinuePolling,
} from './payment-status-polling.utils';
import { parseFinanceTransactionStatus } from '@/shared/lib/payment-status';

void describe('payment-status-polling.utils', () => {
    void it('uses safe default polling cadence under 30 req/60s rate limits', () => {
        assert.equal(DEFAULT_PAYMENT_POLL_INTERVAL_MS, 3000);
        assert.equal(DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS, 20);
    });

    void it('parses only canonical finance transaction statuses at the boundary', () => {
        assert.equal(parseFinanceTransactionStatus('paid'), 'paid');
        assert.equal(parseFinanceTransactionStatus('open'), 'open');
        assert.equal(parseFinanceTransactionStatus('failed'), 'failed');
        assert.equal(parseFinanceTransactionStatus('expired'), 'expired');
        assert.equal(parseFinanceTransactionStatus('canceled'), 'canceled');
        assert.equal(parseFinanceTransactionStatus('cancelled'), 'canceled');
        assert.equal(parseFinanceTransactionStatus('pending'), null);
        assert.equal(parseFinanceTransactionStatus('completed'), null);
        assert.equal(parseFinanceTransactionStatus('unknown'), null);
        assert.equal(parseFinanceTransactionStatus(null), null);
    });

    void it('identifies final statuses that must short-circuit polling', () => {
        assert.equal(isFinalPaymentStatus('paid'), true);
        assert.equal(isFinalPaymentStatus('failed'), true);
        assert.equal(isFinalPaymentStatus('expired'), true);
        assert.equal(isFinalPaymentStatus('canceled'), true);
        assert.equal(isFinalPaymentStatus('unauthorized'), true);

        assert.equal(isFinalPaymentStatus('open'), false);
        assert.equal(isFinalPaymentStatus('timeout'), false);
        assert.equal(isFinalPaymentStatus('error'), false);
    });

    void it('stops polling and resolves open to timeout when max attempts are reached', () => {
        assert.equal(shouldContinuePolling('open', 0, 20), true);
        assert.equal(shouldContinuePolling('open', 19, 20), true);
        assert.equal(shouldContinuePolling('open', 20, 20), false);
        assert.equal(shouldContinuePolling('paid', 1, 20), false);
        assert.equal(shouldContinuePolling('failed', 1, 20), false);

        assert.equal(resolvePollOutcome('open', 19, 20), 'open');
        assert.equal(resolvePollOutcome('open', 20, 20), 'timeout');
        assert.equal(resolvePollOutcome('paid', 20, 20), 'paid');
        assert.equal(resolvePollOutcome('canceled', 5, 20), 'canceled');
    });
});
