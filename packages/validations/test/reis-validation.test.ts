import { describe, expect, it } from 'bun:test';
import {
    createReisPaymentEnrichmentSchema,
    reisPaymentEnrichmentSchema,
} from '../src/schema/trip.zod';
import {
    sendBulkTripEmailSchema,
    sendBulkTripPaymentEmailsSchema,
    sendTripPaymentEmailSchema,
    updateTripSignupActivitiesSchema,
    updateTripSignupStatusSchema,
} from '../src/schema/beheer-trip.zod';

const BASE_ENRICHMENT = {
    first_name: 'Jan',
    last_name: 'Jansen',
    phone_number: '+31612345678',
    date_of_birth: '2000-05-10',
    extra_luggage: false,
    allergies: '',
    special_notes: '',
    willing_to_drive: false,
};

describe('createReisPaymentEnrichmentSchema', () => {
    it('accepts bus trip enrichment without passport fields', () => {
        const schema = createReisPaymentEnrichmentSchema({ isBusTrip: true, tripEndDate: '2027-03-15' });
        const result = schema.safeParse({
            ...BASE_ENRICHMENT,
            is_bus_trip: false,
            id_document: 'none',
            document_number: null,
            document_expiry_date: null,
        });
        expect(result.success).toBe(true);
    });

    it('accepts flight trip enrichment when passport is valid past trip end_date', () => {
        const schema = createReisPaymentEnrichmentSchema({ isBusTrip: false, tripEndDate: '2027-03-15' });
        const result = schema.safeParse({
            ...BASE_ENRICHMENT,
            is_bus_trip: false,
            id_document: 'passport',
            document_number: 'NL123456789',
            document_expiry_date: '2027-03-15',
        });
        expect(result.success).toBe(true);
    });

    it('rejects flight trip when client spoofs is_bus_trip: true without passport', () => {
        const schema = createReisPaymentEnrichmentSchema({ isBusTrip: false, tripEndDate: '2027-03-15' });
        const result = schema.safeParse({
            ...BASE_ENRICHMENT,
            is_bus_trip: true,
            id_document: 'none',
            document_number: null,
            document_expiry_date: null,
        });
        expect(result.success).toBe(false);
    });

    it('rejects invalid document_expiry_date strings like "invalid" or non-existent calendar dates', () => {
        const schema = createReisPaymentEnrichmentSchema({ isBusTrip: false, tripEndDate: '2027-03-15' });

        const invalidStr = schema.safeParse({
            ...BASE_ENRICHMENT,
            id_document: 'passport',
            document_number: 'NL123456789',
            document_expiry_date: 'invalid',
        });
        expect(invalidStr.success).toBe(false);

        const nonExistentDate = schema.safeParse({
            ...BASE_ENRICHMENT,
            id_document: 'passport',
            document_number: 'NL123456789',
            document_expiry_date: '2027-02-31',
        });
        expect(nonExistentDate.success).toBe(false);
    });

    it('rejects passport expiring before trip end_date', () => {
        const schema = createReisPaymentEnrichmentSchema({ isBusTrip: false, tripEndDate: '2027-03-15' });
        const result = schema.safeParse({
            ...BASE_ENRICHMENT,
            id_document: 'passport',
            document_number: 'NL123456789',
            document_expiry_date: '2027-03-14',
        });
        expect(result.success).toBe(false);
    });

    it('rejects invalid date on default reisPaymentEnrichmentSchema as well', () => {
        const result = reisPaymentEnrichmentSchema.safeParse({
            ...BASE_ENRICHMENT,
            is_bus_trip: false,
            id_document: 'passport',
            document_number: 'NL123456789',
            document_expiry_date: 'not-a-date',
        });
        expect(result.success).toBe(false);
    });
});

describe('beheer-trip action schemas', () => {
    it('validates updateTripSignupStatusSchema and rejects arbitrary statuses', () => {
        expect(updateTripSignupStatusSchema.safeParse({ signupId: 12, status: 'confirmed' }).success).toBe(true);
        expect(updateTripSignupStatusSchema.safeParse({ signupId: 12, status: 'cancelled' }).success).toBe(true);
        expect(updateTripSignupStatusSchema.safeParse({ signupId: 12, status: 'hacked' }).success).toBe(false);
        expect(updateTripSignupStatusSchema.safeParse({ signupId: 0, status: 'confirmed' }).success).toBe(false);
    });

    it('validates updateTripSignupActivitiesSchema', () => {
        expect(updateTripSignupActivitiesSchema.safeParse({ signupId: 5, activityIds: [1, 2] }).success).toBe(true);
        expect(updateTripSignupActivitiesSchema.safeParse({ signupId: 5, activityIds: [-1] }).success).toBe(false);
    });

    it('validates payment and bulk email schemas', () => {
        expect(
            sendTripPaymentEmailSchema.safeParse({ signupId: 1, tripId: 2, paymentType: 'deposit' }).success
        ).toBe(true);
        expect(
            sendTripPaymentEmailSchema.safeParse({ signupId: 1, tripId: 2, paymentType: 'invalid' }).success
        ).toBe(false);

        expect(
            sendBulkTripPaymentEmailsSchema.safeParse({ tripId: 2, signupIds: [1, 2], paymentType: 'final' }).success
        ).toBe(true);
        expect(
            sendBulkTripPaymentEmailsSchema.safeParse({ tripId: 2, signupIds: [], paymentType: 'final' }).success
        ).toBe(false);

        expect(
            sendBulkTripEmailSchema.safeParse({
                tripId: 2,
                recipients: [{ email: 'jan@salvemundi.nl', name: 'Jan' }],
                subject: 'Update',
                message: 'Hallo allemaal',
            }).success
        ).toBe(true);

        expect(
            sendBulkTripEmailSchema.safeParse({
                tripId: 2,
                recipients: [{ email: 'not-an-email', name: 'Jan' }],
                subject: 'Update',
                message: 'Hallo',
            }).success
        ).toBe(false);
    });
});
