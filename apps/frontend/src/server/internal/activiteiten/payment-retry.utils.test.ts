import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    evaluateActivityRetryEligibility,
    resolveActivityRetryPrice,
} from './payment-retry.utils';

void describe('payment-retry.utils', () => {
    void it('blocks retrying already paid or cancelled signups', () => {
        const paidResult = evaluateActivityRetryEligibility({
            paymentStatus: 'paid',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: false,
        });
        assert.equal(paidResult.allowed, false);

        const canceledResult = evaluateActivityRetryEligibility({
            paymentStatus: 'canceled',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: true,
        });
        assert.equal(canceledResult.allowed, false);

        const cancelledResult = evaluateActivityRetryEligibility({
            paymentStatus: 'cancelled',
            signupOwnerId: 'user-1',
            signupEmail: 'member@salvemundi.nl',
            currentUserId: 'user-1',
            currentUserEmail: 'member@salvemundi.nl',
            hasValidTransactionToken: true,
        });
        assert.equal(cancelledResult.allowed, false);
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
});
