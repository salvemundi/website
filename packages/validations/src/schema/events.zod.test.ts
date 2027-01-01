import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    ActivitySignupEventSchema,
    BaseEventSchema,
    PaymentSuccessEventSchema,
} from './events.zod';

void describe('events.zod BaseEventSchema correlationId', () => {
    void it('accepts events with and without optional correlationId', () => {
        const withoutCorr = BaseEventSchema.parse({
            event: 'TEST_EVENT',
            timestamp: '2026-01-01T12:00:00.000Z',
        });
        assert.equal(withoutCorr.correlationId, undefined);

        const withCorr = BaseEventSchema.parse({
            event: 'TEST_EVENT',
            timestamp: '2026-01-01T12:00:00.000Z',
            correlationId: 'corr-event-123',
        });
        assert.equal(withCorr.correlationId, 'corr-event-123');

        const paymentEvent = PaymentSuccessEventSchema.parse({
            event: 'PAYMENT_SUCCESS',
            timestamp: '2026-01-01T12:00:00.000Z',
            correlationId: 'corr-pay-456',
            paymentId: 'tr_456',
            email: 'lid@salvemundi.nl',
        });
        assert.equal(paymentEvent.correlationId, 'corr-pay-456');

        const signupEvent = ActivitySignupEventSchema.parse({
            event: 'ACTIVITY_SIGNUP_SUCCESS',
            timestamp: '2026-01-01T12:00:00.000Z',
            email: 'lid@salvemundi.nl',
            name: 'Deelnemer',
            eventName: 'Borrel',
            eventDate: '2026-02-01',
            signupId: 42,
        });
        assert.equal(signupEvent.correlationId, undefined);
    });
});
