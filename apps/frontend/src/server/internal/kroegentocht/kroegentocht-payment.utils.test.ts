import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeKroegentochtPaymentWithRollback } from './kroegentocht-payment.utils';
import type { FinancePaymentRequest } from '@/server/integrations/FinanceApiClient';

const SAMPLE_REQUEST: FinancePaymentRequest = {
    amount: 2,
    description: 'Kroegentocht Tickets (2x)',
    registrationId: 99,
    registrationType: 'pub_crawl_signup',
    email: 'lid@salvemundi.nl',
    firstName: 'Jan',
    isContribution: false,
    redirectUrl: 'https://salvemundi.nl/kroegentocht/bevestiging?id=99',
    webhookUrl: 'https://salvemundi.nl/api/finance/webhook/mollie',
    idempotencyKey: 'pub-crawl-99-key',
};

void describe('executeKroegentochtPaymentWithRollback', () => {
    void it('deletes tickets before signup when requestPayment throws and returns user-facing error', async () => {
        const order: string[] = [];
        let capturedPaymentErr: unknown = null;

        const result = await executeKroegentochtPaymentWithRollback(99, SAMPLE_REQUEST, {
            requestPayment: async () => {
                order.push('requestPayment');
                throw new Error('Finance timeout');
            },
            deleteTicketsBySignupId: async (id) => {
                order.push(`deleteTickets:${id}`);
            },
            deleteSignup: async (id) => {
                order.push(`deleteSignup:${id}`);
            },
            onPaymentError: (err) => {
                capturedPaymentErr = err;
            },
        });

        assert.equal(result.success, false);
        assert.deepEqual(order, ['requestPayment', 'deleteTickets:99', 'deleteSignup:99']);
        assert.ok(capturedPaymentErr instanceof Error);
    });

    void it('deletes tickets before signup when checkoutUrl is missing and does not mask error if rollback throws', async () => {
        const order: string[] = [];
        let rollbackErrorCaptured = false;

        const result = await executeKroegentochtPaymentWithRollback(99, SAMPLE_REQUEST, {
            requestPayment: async () => ({}),
            deleteTicketsBySignupId: async (id) => {
                order.push(`deleteTickets:${id}`);
                throw new Error('DB cleanup failed');
            },
            deleteSignup: async (id) => {
                order.push(`deleteSignup:${id}`);
            },
            onRollbackError: () => {
                rollbackErrorCaptured = true;
            },
        });

        assert.equal(result.success, false);
        assert.deepEqual(order, ['deleteTickets:99']);
        assert.equal(rollbackErrorCaptured, true);
    });

    void it('returns checkoutUrl without triggering rollback on success', async () => {
        let rollbackCalled = false;

        const result = await executeKroegentochtPaymentWithRollback(99, SAMPLE_REQUEST, {
            requestPayment: async () => ({ checkoutUrl: 'https://www.mollie.com/checkout/test' }),
            deleteTicketsBySignupId: async () => {
                rollbackCalled = true;
            },
            deleteSignup: async () => {
                rollbackCalled = true;
            },
        });

        assert.deepEqual(result, {
            success: true,
            checkoutUrl: 'https://www.mollie.com/checkout/test',
        });
        assert.equal(rollbackCalled, false);
    });
});
