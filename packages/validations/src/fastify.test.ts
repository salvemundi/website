import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import './zod-nl';
import { parseOrReply400, type FastifyReplyLike, type FastifyValidationErrorBody } from './fastify';
import {
    azureEntraIdParamSchema,
    azureGroupOwnerSchema,
    azureProvisionUserSchema,
    azureUserIdParamSchema,
} from './schema/azure-sync.zod';
import {
    financeApprovePaymentSchema,
    financeCreatePaymentSchema,
    financeStatusIdParamSchema,
    mollieWebhookSchema,
    tripPaymentRequestSchema,
} from './schema/finance.zod';

interface RecordedReply {
    statusCode: number | null;
    payload: FastifyValidationErrorBody | null;
    reply: FastifyReplyLike;
}

function createReplyRecorder(): RecordedReply {
    const state: RecordedReply = {
        statusCode: null,
        payload: null,
        reply: {
            status(code: number) {
                state.statusCode = code;
                return {
                    send(payload: FastifyValidationErrorBody) {
                        state.payload = payload;
                        return payload;
                    },
                };
            },
        },
    };
    return state;
}

void describe('parseOrReply400 Fastify validatiehelper', () => {
    void it('geeft 400 (geen crash) bij lege of ontbrekende body en lekt geen PII in response', () => {
        const recEmpty = createReplyRecorder();
        const emptyRes = parseOrReply400(azureProvisionUserSchema, undefined, recEmpty.reply);
        assert.equal(emptyRes, null);
        assert.equal(recEmpty.statusCode, 400);
        assert.ok(recEmpty.payload !== null);
        assert.equal(recEmpty.payload.error, 'Ongeldige invoer');
        assert.ok(recEmpty.payload.issues.length >= 3);

        const recPii = createReplyRecorder();
        const secretEmail = 'geheim.lid@example.com';
        const piiRes = parseOrReply400(
            azureProvisionUserSchema,
            { email: secretEmail, firstName: '', lastName: '' },
            recPii.reply
        );
        assert.equal(piiRes, null);
        assert.equal(recPii.statusCode, 400);
        assert.equal(JSON.stringify(recPii.payload).includes(secretEmail), false);
    });

    void it('weigert ongeldige entraId en userId UUID-params/bodies met 400', () => {
        const recEntra = createReplyRecorder();
        assert.equal(parseOrReply400(azureEntraIdParamSchema, { entraId: 'not-a-uuid' }, recEntra.reply), null);
        assert.equal(recEntra.statusCode, 400);
        assert.equal(recEntra.payload?.issues[0]?.path, 'entraId');

        const recUserParam = createReplyRecorder();
        assert.equal(parseOrReply400(azureUserIdParamSchema, { userId: '../graph-injection' }, recUserParam.reply), null);
        assert.equal(recUserParam.statusCode, 400);
        assert.equal(recUserParam.payload?.issues[0]?.path, 'userId');

        const recOwnerBody = createReplyRecorder();
        assert.equal(parseOrReply400(azureGroupOwnerSchema, null, recOwnerBody.reply), null);
        assert.equal(recOwnerBody.statusCode, 400);

        const validUuid = '11111111-2222-4333-8444-555555555555';
        const recValid = createReplyRecorder();
        const parsed = parseOrReply400(azureEntraIdParamSchema, { entraId: validUuid }, recValid.reply);
        assert.deepEqual(parsed, { entraId: validUuid });
        assert.equal(recValid.statusCode, null);
    });

    void it('staat amount: 0 (100%-coupon) toe op /api/finance/create en weigert negatief bedrag of ongeldige URL', () => {
        const recZero = createReplyRecorder();
        const validFree = parseOrReply400(
            financeCreatePaymentSchema,
            {
                amount: 0,
                description: 'Gratis activiteit met coupon',
                redirectUrl: 'https://salvemundi.nl/bevestiging',
                registrationId: 42,
                registrationType: 'event_signup',
                email: 'lid@salvemundi.nl',
                firstName: 'Jan',
                couponCode: 'GRATIS100',
            },
            recZero.reply
        );
        assert.ok(validFree !== null);
        assert.equal(validFree.amount, 0);
        assert.equal(recZero.statusCode, null);

        const recNeg = createReplyRecorder();
        assert.equal(
            parseOrReply400(
                financeCreatePaymentSchema,
                { amount: -5, description: 'Negatief', redirectUrl: 'https://salvemundi.nl/bevestiging' },
                recNeg.reply
            ),
            null
        );
        assert.equal(recNeg.statusCode, 400);

        const recUrl = createReplyRecorder();
        assert.equal(
            parseOrReply400(
                financeCreatePaymentSchema,
                { amount: 10, description: 'Test', redirectUrl: 'javascript:alert(1)' },
                recUrl.reply
            ),
            null
        );
        assert.equal(recUrl.statusCode, 400);
    });

    void it('valideert Mollie webhook, approve, status UUID en trip-payment-request', () => {
        const recWebhook = createReplyRecorder();
        assert.equal(parseOrReply400(mollieWebhookSchema, { id: 'invalid_123' }, recWebhook.reply), null);
        assert.equal(recWebhook.statusCode, 400);

        const recApprove = createReplyRecorder();
        const okApprove = parseOrReply400(financeApprovePaymentSchema, { mollieId: 'tr_WDqYK6vllg' }, recApprove.reply);
        assert.deepEqual(okApprove, { mollieId: 'tr_WDqYK6vllg' });

        const recStatus = createReplyRecorder();
        assert.equal(parseOrReply400(financeStatusIdParamSchema, { id: 'geen-uuid' }, recStatus.reply), null);
        assert.equal(recStatus.statusCode, 400);

        const recTrip = createReplyRecorder();
        const okTrip = parseOrReply400(
            tripPaymentRequestSchema,
            { signupId: 12, tripId: 3, paymentType: 'deposit', isConfirmedByUser: true },
            recTrip.reply
        );
        assert.deepEqual(okTrip, { signupId: 12, tripId: 3, paymentType: 'deposit', isConfirmedByUser: true });
    });
});
