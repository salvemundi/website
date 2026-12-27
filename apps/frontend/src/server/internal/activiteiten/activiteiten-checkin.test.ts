import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    canTogglePaidCheckIn,
    maskActivityQrToken,
    performToggleCheckIn,
    type ToggleCheckInSignupRecord,
} from './activiteiten-checkin';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
    activeEventSignupWhere,
    activeWebshopPreorderWhere,
    completedWebshopPreorderWhere,
    paidEventSignupWhere,
    paidPubCrawlSignupWhere,
    paidTransactionWhere,
} from '@salvemundi/db/payment-visibility';

void describe('activiteiten-checkin paid guard & qr masking', () => {
    void it('blocks manual check-in for unpaid activity signups and never mutates DB', async () => {
        for (const status of ['open', 'failed', 'canceled', 'expired', null]) {
            let updateCalled = false;
            const record: ToggleCheckInSignupRecord = {
                id: 42,
                event_id: 7,
                participant_name: 'Test Lid',
                payment_status: status,
                checked_in: false,
            };

            const res = await performToggleCheckIn(
                { signupId: 42, eventId: 7, checkedIn: true },
                {
                    verifyBola: async () => undefined,
                    findSignupById: async () => record,
                    updateSignupCheckIn: async () => {
                        updateCalled = true;
                        return true;
                    },
                    revalidate: () => undefined,
                    setAudit: () => undefined,
                }
            );

            assert.equal(res.success, false);
            assert.equal(updateCalled, false);
        }
    });

    void it('allows manual check-in for paid activity signups and check-out regardless of status', async () => {
        let updateCalled = false;
        const paidRecord: ToggleCheckInSignupRecord = {
            id: 42,
            event_id: 7,
            participant_name: 'Betaald Lid',
            payment_status: 'paid',
            checked_in: false,
        };

        const res = await performToggleCheckIn(
            { signupId: 42, eventId: 7, checkedIn: true },
            {
                verifyBola: async () => undefined,
                findSignupById: async () => paidRecord,
                updateSignupCheckIn: async () => {
                    updateCalled = true;
                    return true;
                },
                revalidate: () => undefined,
                setAudit: () => undefined,
                now: () => new Date('2026-12-27T12:00:00.000Z'),
            }
        );

        assert.equal(res.success, true);
        assert.equal(updateCalled, true);

        assert.equal(canTogglePaidCheckIn('open', true), false);
        assert.equal(canTogglePaidCheckIn('failed', true), false);
        assert.equal(canTogglePaidCheckIn('paid', true), true);
        assert.equal(canTogglePaidCheckIn('open', false), true);
    });

    void it('masks qr_token unless payment_status is paid', () => {
        assert.equal(maskActivityQrToken('paid', 'r-7-valid-token'), 'r-7-valid-token');
        assert.equal(maskActivityQrToken('open', 'r-7-unpaid-token'), '');
        assert.equal(maskActivityQrToken('failed', 'r-7-unpaid-token'), '');
        assert.equal(maskActivityQrToken(null, 'r-7-unpaid-token'), '');
    });

    void it('generates strict SQL visibility predicates for paid and 15-minute active checkout windows', () => {
        const dialect = new PgDialect();

        const paidEventSql = dialect.sqlToQuery(paidEventSignupWhere());
        assert.match(paidEventSql.sql, /"payment_status" = \$1/);
        assert.deepEqual(paidEventSql.params, ['paid']);

        const activeEventSql = dialect.sqlToQuery(activeEventSignupWhere());
        assert.match(activeEventSql.sql, /"payment_status" = \$1/);
        assert.match(activeEventSql.sql, /"payment_status" = \$2/);
        assert.match(activeEventSql.sql, /INTERVAL '1 minute'/);
        assert.deepEqual(activeEventSql.params, ['paid', 'open', 15]);

        const paidPubCrawlSql = dialect.sqlToQuery(paidPubCrawlSignupWhere());
        assert.deepEqual(paidPubCrawlSql.params, ['paid']);

        const completedWebshopSql = dialect.sqlToQuery(completedWebshopPreorderWhere());
        assert.deepEqual(completedWebshopSql.params, ['completed']);

        const activeWebshopSql = dialect.sqlToQuery(activeWebshopPreorderWhere());
        assert.match(activeWebshopSql.sql, /INTERVAL '1 minute'/);
        assert.deepEqual(activeWebshopSql.params, ['completed', 'awaiting_deposit', 15]);

        const paidTxSql = dialect.sqlToQuery(paidTransactionWhere());
        assert.deepEqual(paidTxSql.params, ['paid']);
    });
});
