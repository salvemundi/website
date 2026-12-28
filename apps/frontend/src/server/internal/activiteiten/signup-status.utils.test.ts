import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { type EventSignup } from '@salvemundi/validations/schema/activity.zod';
import { timingSafeCompare } from '@salvemundi/validations/security';
import {
    resolveSignupStatus,
    type SignupStatusDeps,
} from './signup-status.utils';

const sampleEventSignup: EventSignup = {
    id: 42,
    event_id: 7,
    participant_name: 'Jan Jansen',
    participant_email: 'jan@salvemundi.nl',
    payment_status: 'paid',
    qr_token: 'r-7-11111111-2222-4333-8444-555555555555',
    directus_relations: 'user-owner-123',
    checked_in: false,
    checked_in_at: null,
    created_at: '2026-11-01T10:00:00.000Z',
    is_member: true,
    participant_phone: null,
    submission_file_url: null,
};

function createDeps(overrides: Partial<SignupStatusDeps> = {}): SignupStatusDeps {
    return {
        isValidToken: (token) => /^[a-zA-Z0-9_-]{1,128}$/.test(token),
        fetchFinanceStatus: async () => null,
        findTransactionByToken: async () => null,
        fetchEventSignupById: async (id) => (id === 42 ? sampleEventSignup : null),
        fetchPubCrawlSignupById: async () => null,
        fetchTripSignupById: async () => null,
        getSessionUser: async () => null,
        ...overrides,
    };
}

void describe('timingSafeCompare', () => {
    void it('returns true for identical non-empty tokens and false otherwise', () => {
        assert.equal(timingSafeCompare('secret-token', 'secret-token'), true);
        assert.equal(timingSafeCompare('secret-token', 'secret-tokeN'), false);
        assert.equal(timingSafeCompare('short', 'much-longer-token'), false);
        assert.equal(timingSafeCompare('', ''), false);
        assert.equal(timingSafeCompare(null, 'secret-token'), false);
    });
});

void describe('resolveSignupStatus IDOR protection', () => {
    void it('blocks bare numeric id without token or session', async () => {
        const res = await resolveSignupStatus('42', undefined, createDeps());
        assert.deepEqual(res, { status: 'unauthorized' });
        assert.equal(res.signup, undefined);
    });

    void it('blocks numeric id when wrong token is provided by unauthenticated user', async () => {
        const res = await resolveSignupStatus('42', 'r-7-wrong-token', createDeps());
        assert.deepEqual(res, { status: 'unauthorized' });
    });

    void it('blocks numeric id when logged in as a different non-committee user', async () => {
        const res = await resolveSignupStatus(
            '42',
            undefined,
            createDeps({
                getSessionUser: async () => ({
                    id: 'other-user-999',
                    email: 'other@salvemundi.nl',
                    committees: [],
                }),
            })
        );
        assert.deepEqual(res, { status: 'unauthorized' });
    });

    void it('blocks numeric id when transaction token belongs to another signup', async () => {
        const res = await resolveSignupStatus(
            '42',
            'tr_other_signup',
            createDeps({
                findTransactionByToken: async () => ({
                    payment_status: 'paid',
                    product_type: 'event_signup',
                    registration: 999,
                    pub_crawl_signup: null,
                    trip_signup: null,
                    mollie_id: 'tr_other_signup',
                    access_token: null,
                    transaction_id: null,
                }),
            })
        );
        assert.deepEqual(res, { status: 'unauthorized' });
    });

    void it('allows access with matching qr_token (e.g. free activity redirect)', async () => {
        const res = await resolveSignupStatus(
            '42',
            sampleEventSignup.qr_token ?? undefined,
            createDeps()
        );
        assert.equal(res.status, 'paid');
        assert.deepEqual(res.signup, sampleEventSignup);
    });

    void it('allows access with matching transaction token for the same signup', async () => {
        const res = await resolveSignupStatus(
            '42',
            'tr_valid_42',
            createDeps({
                findTransactionByToken: async () => ({
                    payment_status: 'paid',
                    product_type: 'event_signup',
                    registration: 42,
                    pub_crawl_signup: null,
                    trip_signup: null,
                    mollie_id: 'tr_valid_42',
                    access_token: null,
                    transaction_id: null,
                }),
            })
        );
        assert.equal(res.status, 'paid');
        assert.deepEqual(res.signup, sampleEventSignup);
    });

    void it('allows access when logged-in user owns signup by user id', async () => {
        const res = await resolveSignupStatus(
            '42',
            undefined,
            createDeps({
                getSessionUser: async () => ({
                    id: 'user-owner-123',
                    email: 'different@salvemundi.nl',
                    committees: [],
                }),
            })
        );
        assert.equal(res.status, 'paid');
        assert.deepEqual(res.signup, sampleEventSignup);
    });

    void it('allows access when logged-in user owns signup by email (case-insensitive)', async () => {
        const res = await resolveSignupStatus(
            '42',
            undefined,
            createDeps({
                getSessionUser: async () => ({
                    id: 'different-user-id',
                    email: 'JAN@SALVEMUNDI.NL',
                    committees: [],
                }),
            })
        );
        assert.equal(res.status, 'paid');
        assert.deepEqual(res.signup, sampleEventSignup);
    });
});
