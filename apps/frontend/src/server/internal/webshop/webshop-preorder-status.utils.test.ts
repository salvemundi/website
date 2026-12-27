import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveWebshopPreorderStatus } from './webshop-preorder-status.utils';
import type { PublicPreorderStatusDTO } from '@/server/queries/webshop/public-webshop.queries';

const SAMPLE_PREORDER: PublicPreorderStatusDTO = {
    id: 42,
    status: 'awaiting_deposit',
    deposit_paid: false,
    subtotal_amount: '25.00',
    lines: [],
};

void describe('resolveWebshopPreorderStatus', () => {
    void it('returns unauthorized when access check fails without calling finance sync', async () => {
        let syncCalled = false;
        const result = await resolveWebshopPreorderStatus(
            { preorderId: 42, accessToken: 'wrong-token', transactionToken: 'tx-1' },
            {
                getPreorderStatus: async () => ({ status: 'unauthorized' }),
                syncPreorderPaymentStatus: async () => {
                    syncCalled = true;
                    return 'paid';
                },
            }
        );

        assert.equal(result.status, 'unauthorized');
        assert.equal(result.preorder, undefined);
        assert.equal(syncCalled, false);
    });

    void it('maps failed, expired, and canceled transactions directly without keeping status open', async () => {
        for (const terminalStatus of ['failed', 'expired', 'canceled'] as const) {
            const result = await resolveWebshopPreorderStatus(
                { preorderId: 42, accessToken: 'valid', transactionToken: 'tx-1' },
                {
                    getPreorderStatus: async () => ({ status: 'ok', preorder: SAMPLE_PREORDER }),
                    syncPreorderPaymentStatus: async () => terminalStatus,
                }
            );
            assert.equal(result.status, terminalStatus);
            assert.equal(result.preorder?.id, 42);
        }
    });

    void it('refreshes preorder when finance sync reports paid and maps DB completed/cancelled states', async () => {
        let fetchCount = 0;
        const paidResult = await resolveWebshopPreorderStatus(
            { preorderId: 42, accessToken: 'valid', transactionToken: 'tx-paid' },
            {
                getPreorderStatus: async () => {
                    fetchCount += 1;
                    return {
                        status: 'ok',
                        preorder:
                            fetchCount === 1
                                ? SAMPLE_PREORDER
                                : { ...SAMPLE_PREORDER, status: 'completed', deposit_paid: true },
                    };
                },
                syncPreorderPaymentStatus: async () => 'paid',
            }
        );

        assert.equal(paidResult.status, 'paid');
        assert.equal(paidResult.preorder?.deposit_paid, true);
        assert.equal(fetchCount, 2);

        const cancelledDbResult = await resolveWebshopPreorderStatus(
            { preorderId: 42, accessToken: 'valid' },
            {
                getPreorderStatus: async () => ({
                    status: 'ok',
                    preorder: { ...SAMPLE_PREORDER, status: 'cancelled' },
                }),
                syncPreorderPaymentStatus: async () => null,
            }
        );
        assert.equal(cancelledDbResult.status, 'canceled');
    });
});
