import { type FastifyInstance } from 'fastify';
import {
    PaymentSuccessEventSchema,
    type MolliePaymentMetadata,
    type TripPaymentEventType,
} from '@salvemundi/validations';
import { getMollieClient } from '../services/mollie.service.js';
import { PaymentService } from '../services/payment.service.js';
import crypto from 'node:crypto';
import { verifyInternalToken } from '../middleware/auth.js';
import { getCorrelationId, resolveCorrelationId } from '@salvemundi/logging';
import { getFinanceLogger } from '../utils/logger.js';
import { schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';

const PRODUCT_TYPE_MAP = new Map<string, string>([
    ['pub_crawl_signup', 'Kroegentocht'],
    ['trip_signup', 'Reis'],
    ['event_signup', 'Activiteit'],
    ['webshop_preorder', 'Webshop']
]);

type PaymentEventRegistrationType = 'event_signup' | 'pub_crawl_signup' | 'trip_signup' | 'membership';

const PRODUCT_TYPE_TO_REGISTRATION_TYPE = new Map<string, PaymentEventRegistrationType>([
    ['Kroegentocht', 'pub_crawl_signup'],
    ['pub_crawl', 'pub_crawl_signup'],
    ['pub_crawl_signup', 'pub_crawl_signup'],
    ['Reis', 'trip_signup'],
    ['trip', 'trip_signup'],
    ['trip_signup', 'trip_signup'],
    ['Activiteit', 'event_signup'],
    ['event', 'event_signup'],
    ['event_signup', 'event_signup'],
    ['membership', 'membership'],
]);

function resolveApproveRegistrationType(
    productType: string | null | undefined,
    tx: { trip_signup: number | null; pub_crawl_signup: number | null; registration: number | null },
    metadataType?: string
): PaymentEventRegistrationType | undefined {
    if (productType) {
        const mapped = PRODUCT_TYPE_TO_REGISTRATION_TYPE.get(productType);
        if (mapped) return mapped;
    }
    if (metadataType) {
        const mapped = PRODUCT_TYPE_TO_REGISTRATION_TYPE.get(metadataType);
        if (mapped) return mapped;
    }
    if (tx.trip_signup) return 'trip_signup';
    if (tx.pub_crawl_signup) return 'pub_crawl_signup';
    if (tx.registration) return 'event_signup';
    return undefined;
}

function normalizeApprovePaymentType(value: string | undefined): TripPaymentEventType | null {
    if (value === 'deposit' || value === 'final' || value === 'full') {
        return value;
    }
    return null;
}

export default async function paymentsRoutes(fastify: FastifyInstance) {
    await Promise.resolve();

    fastify.post<{
        Body: {
            amount: number;
            description: string;
            productName?: string;
            registrationId: string | number;
            registrationType: string;
            email: string;
            firstName: string;
            lastName: string;
            phoneNumber?: string;
            dateOfBirth?: string;
            isContribution?: boolean;
            isNewMember?: boolean;
            userId?: string | null;
            redirectUrl: string;
            couponCode?: string | null;
            paymentType?: string;
        }
    }>('/create', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const {
            amount,
            description,
            productName,
            registrationId,
            registrationType,
            email,
            firstName,
            lastName,
            phoneNumber,
            dateOfBirth,
            isContribution,
            userId,
            redirectUrl,
            couponCode,
            paymentType
        } = request.body;

        if (!Number.isFinite(amount) || amount < 0 || !description || !redirectUrl) {
            return reply.status(400).send({ error: 'Missing required fields (amount, description, redirectUrl)' });
        }

        // A coupon can discount a registration down to 0. Mollie doesn't support 0-value
        // payments, so we skip the checkout entirely and finalize the transaction as paid
        // right away instead of forcing the user through a real (e.g. 1 cent) payment.
        const isFree = amount <= 0;

        try {
            const accessToken = crypto.randomUUID();
            const separator = redirectUrl.includes('?') ? '&' : '?';
            const finalRedirectUrl = `${redirectUrl}${separator}t=${accessToken}`;

            const metadata: MolliePaymentMetadata = {
                registrationId,
                registrationType,
                userId,
                email,
                firstName,
                lastName,
                phoneNumber,
                dateOfBirth,
                isContribution,
                couponCode,
                paymentType
            };

            let molliePaymentId: string;
            let checkoutUrl: string | undefined;

            if (isFree) {
                molliePaymentId = `free_${crypto.randomUUID()}`;
            } else {
                const mollie = getMollieClient();

                const webhookUrl = process.env.PUBLIC_URL && !process.env.PUBLIC_URL.includes('localhost')
                    ? `${process.env.PUBLIC_URL}/api/finance/webhook/mollie`
                    : undefined;

                request.log.info(`[payments.routes.ts][paymentRoutes] Creating Mollie payment with webhookUrl: ${webhookUrl || 'undefined'}`);

                const payment = await mollie.payments.create({
                    amount: {
                        currency: 'EUR',
                        value: amount.toFixed(2)
                    },
                    description,
                    redirectUrl: finalRedirectUrl,
                    ...(webhookUrl ? { webhookUrl } : {}),
                    metadata
                });

                molliePaymentId = payment.id;
                checkoutUrl = payment._links.checkout?.href;
            }

            let productType = 'Overig';
            if (isContribution) {
                productType = 'membership';
            } else if (registrationType && PRODUCT_TYPE_MAP.has(registrationType)) {
                productType = PRODUCT_TYPE_MAP.get(registrationType) || 'Overig';
            } else if (registrationType) {
                productType = registrationType;
            }

            const insertData = {
                mollie_id: molliePaymentId,
                transaction_id: molliePaymentId,
                amount: amount,
                payment_status: 'open',
                product_name: productName || description,
                product_type: productType,
                user_id: userId || null,
                email: email || null,
                first_name: firstName || null,
                last_name: lastName || null,
                access_token: accessToken,
                coupon_code: couponCode || null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            } as typeof schema.transactions.$inferInsert;

            if (registrationType === 'event_signup' || registrationType === 'membership') {
                insertData.registration = Number(registrationId) || null;
            } else if (registrationType === 'trip_signup') {
                insertData.trip_signup = Number(registrationId) || null;
            } else if (registrationType === 'pub_crawl_signup') {
                insertData.pub_crawl_signup = Number(registrationId) || null;
            } else if (registrationType === 'webshop_preorder') {
                insertData.webshop_preorder = Number(registrationId) || null;
            }

            const dbResult = await fastify.db
                .insert(schema.transactions)
                .values(insertData)
                .returning({ id: schema.transactions.id })
                .then((res: { id: number }[]) => res[0]);

            const transactionDbId = dbResult.id;
            if (!transactionDbId) {
                throw new Error('Failed to retrieve inserted transaction ID');
            }

            if (registrationType === 'pub_crawl_signup' && registrationId) {
                await fastify.db
                    .insert(schema.pub_crawl_signups_transactions)
                    .values({
                        pub_crawl_signups_id: Number(registrationId),
                        transactions_id: transactionDbId
                    });
                request.log.info(`[payments.routes.ts][paymentRoutes] Linked transaction ${transactionDbId} to pub_crawl_signup ${registrationId}`);
            }

            if (isFree) {
                await PaymentService.finalizePayment(fastify, molliePaymentId, 'paid', metadata, accessToken);
                request.log.info(`[payments.routes.ts][paymentRoutes] Finalized free (coupon-covered) transaction ${transactionDbId} without Mollie checkout`);
                return { checkoutUrl: finalRedirectUrl, mollie_id: molliePaymentId, access_token: accessToken, free: true };
            }

            return { checkoutUrl, mollie_id: molliePaymentId, access_token: accessToken };
        } catch (error: unknown) {
            const err = error as { message?: string; code?: string; detail?: string };
            request.log.error({ error, message: err.message, code: err.code, detail: err.detail }, '[payments.routes.ts][paymentRoutes] Error creating payment');
            await getFinanceLogger(fastify.db).error('finance.payment.failed', error, {
                resourceType: registrationType,
                resourceId: String(registrationId),
                resourceLabel: productName || description,
                metadata: {
                    stage: 'create_payment',
                    amount,
                    registration_type: registrationType
                }
            });
            return reply.status(500).send({ error: 'Failed to create payment', message: err.message || 'Unknown error' });
        }
    });

    fastify.post<{ Body: { mollieId: string } }>('/approve', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const { mollieId } = request.body;
        if (!mollieId) return reply.status(400).send({ error: 'Missing mollieId' });

        try {
            const txRows = await fastify.db
                .select()
                .from(schema.transactions)
                .where(eq(schema.transactions.mollie_id, mollieId))
                .limit(1);

            const tx = txRows.at(0);
            if (!tx) {
                return reply.status(404).send({ error: 'Transaction not found' });
            }

            if (tx.payment_status !== 'paid') {
                return reply.status(400).send({ error: 'Transaction is not paid yet' });
            }

            await fastify.db
                .update(schema.transactions)
                .set({
                    approval_status: 'approved',
                    updated_at: new Date().toISOString()
                })
                .where(eq(schema.transactions.mollie_id, mollieId));

            const mollie = getMollieClient();
            const payment = await mollie.payments.get(mollieId);
            const rawMetadata: unknown = payment.metadata;
            const metadata =
                rawMetadata && typeof rawMetadata === 'object'
                    ? (rawMetadata as MolliePaymentMetadata)
                    : ({} as MolliePaymentMetadata);

            const registrationType = resolveApproveRegistrationType(tx.product_type, tx, metadata.registrationType);
            const eventData = PaymentSuccessEventSchema.parse({
                event: 'PAYMENT_SUCCESS',
                correlationId: resolveCorrelationId(getCorrelationId()),
                userId: tx.user_id,
                paymentId: tx.mollie_id,
                email: tx.email || metadata.email,
                registrationId: tx.registration || tx.trip_signup || tx.pub_crawl_signup || null,
                registrationType,
                paymentType: normalizeApprovePaymentType(metadata.paymentType),
                isContribution: tx.product_type === 'membership',
                isNewMember: !tx.user_id && tx.product_type === 'membership',
                accessToken: tx.access_token,
                firstName: tx.first_name || metadata.firstName || null,
                lastName: tx.last_name || metadata.lastName || null,
                phoneNumber: metadata.phoneNumber || null,
                dateOfBirth: metadata.dateOfBirth || null,
                timestamp: new Date().toISOString()
            });

            await fastify.redis.xadd('v7:events', 'MAXLEN', '~', '10000', '*', 'payload', JSON.stringify(eventData));
            request.log.info({ paymentId: mollieId }, `[payments.routes.ts][paymentRoutes] Manually approved and published success event for ${mollieId}`);

            return { success: true };
        } catch (error: unknown) {
            const err = error as Error;
            request.log.error({ err: error, paymentId: mollieId }, `[payments.routes.ts][paymentRoutes] Approval failed for ${mollieId}`);
            await getFinanceLogger(fastify.db).error('finance.payment.failed', error, {
                resourceType: 'transaction',
                resourceId: mollieId,
                resourceLabel: mollieId,
                metadata: { stage: 'manual_approve' }
            });
            
            if (err.message && err.message.includes('wrong mode is used')) {
                return reply.status(400).send({ 
                    error: 'Approval failed', 
                    message: 'Deze betaling is gedaan in een andere modus (live/test) dan de actieve API-key van deze container. Schakel over naar de juiste omgeving.' 
                });
            }
            
            return reply.status(500).send({ error: 'Approval failed', message: err.message });
        }
    });
}
