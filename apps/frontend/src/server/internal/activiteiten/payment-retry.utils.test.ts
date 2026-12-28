import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';
import { activeEventSignupCountWhere } from '@salvemundi/db/payment-visibility';
import {
    evaluateActivityRetryEligibility,
    isOpenAttemptExpired,
    resolveActivityRetryPrice,
} from './payment-retry.utils';

void describe('payment-retry.utils', () => {
    void it('blocks retrying paid, canceled, failed, or expired signups (only active open allowed)', () => {
        for (const status of ['paid', 'canceled', 'cancelled', 'failed', 'expired', null]) {
            const result = evaluateActivityRetryEligibility({
                paymentStatus: status,
                signupOwnerId: 'user-1',
                signupEmail: 'member@salvemundi.nl',
                currentUserId: 'user-1',
                currentUserEmail: 'member@salvemundi.nl',
                hasValidTransactionToken: true,
            });
            assert.equal(result.allowed, false, `Expected status=${String(status)} to be rejected`);
        }
    });

    void it('enforces the 15-minute checkout window, deadline, and isPast checks', () => {
        const now = new Date('2026-12-27T12:30:00.000Z');
        const withinWindow = '2026-12-27T12:16:00.000Z';
        const expiredWindow = '2026-12-27T12:14:00.000Z';

        assert.equal(isOpenAttemptExpired(withinWindow, now), false);
        assert.equal(isOpenAttemptExpired(expiredWindow, now), true);

        const activeAllowed = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: false,
            createdAt: withinWindow,
            isPast: false,
            isDeadlinePassed: false,
            now,
        });
        assert.equal(activeAllowed.allowed, true);

        const expiredRejected = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: false,
            createdAt: expiredWindow,
            isPast: false,
            isDeadlinePassed: false,
            now,
        });
        assert.equal(expiredRejected.allowed, false);

        const pastRejected = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: false,
            createdAt: withinWindow,
            isPast: true,
            isDeadlinePassed: false,
            now,
        });
        assert.equal(pastRejected.allowed, false);

        const deadlineRejected = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: false,
            createdAt: withinWindow,
            isPast: false,
            isDeadlinePassed: true,
            now,
        });
        assert.equal(deadlineRejected.allowed, false);
    });

    void it('allows strict owner by user id or guest with valid transaction token, and blocks others', () => {
        const ownerAllowed = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: false,
        });
        assert.equal(ownerAllowed.allowed, true);

        const otherUserBlocked = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-2',
            currentUserEmail: 'committee@salvemundi.nl',
            hasValidTransactionToken: false,
        });
        assert.equal(otherUserBlocked.allowed, false);

        const guestWithTokenAllowed = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: null,
            signupEmail: 'guest@example.com',
            currentUserId: null,
            currentUserEmail: null,
            hasValidTransactionToken: true,
        });
        assert.equal(guestWithTokenAllowed.allowed, true);

        const guestWithoutTokenBlocked = evaluateActivityRetryEligibility({
            paymentStatus: 'open',
            signupOwnerId: null,
            signupEmail: 'guest@example.com',
            currentUserId: null,
            currentUserEmail: null,
            hasValidTransactionToken: false,
        });
        assert.equal(guestWithoutTokenBlocked.allowed, false);
    });

    void it('resolves member vs non-member price from the original signup status', () => {
        assert.equal(
            resolveActivityRetryPrice({ isMember: true, priceMembers: '7.50', priceNonMembers: '12.50' }),
            7.5
        );
        assert.equal(
            resolveActivityRetryPrice({ isMember: false, priceMembers: '7.50', priceNonMembers: '12.50' }),
            12.5
        );
        assert.equal(
            resolveActivityRetryPrice({ isMember: true, priceMembers: null, priceNonMembers: '12.50' }),
            0
        );
    });

    void it('excludes the retried signup id from active capacity count so the last spot is not self-blocked', () => {
        const dialect = new PgDialect();
        const withoutExclude = dialect.sqlToQuery(activeEventSignupCountWhere(99));
        assert.doesNotMatch(withoutExclude.sql, /"id" <> /);
        assert.deepEqual(withoutExclude.params, [99, 'paid', 'open', 15]);

        const withExclude = dialect.sqlToQuery(activeEventSignupCountWhere(99, 555));
        assert.match(withExclude.sql, /"id" <> \$5/);
        assert.deepEqual(withExclude.params, [99, 'paid', 'open', 15, 555]);
    });
});
