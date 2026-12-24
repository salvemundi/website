import { type FastifyInstance } from 'fastify';
import {
    PaymentSuccessEventSchema,
    type MolliePaymentMetadata,
    type TripPaymentEventType,
} from '@salvemundi/validations';
import { and, eq, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { schema } from '@salvemundi/db';
import { createServiceLogger } from '@salvemundi/logging';
import { RegistrationService } from './registration.service.js';
import { CacheInvalidationService } from './cache-invalidation.js';

export interface FinanceMolliePaymentMetadata extends MolliePaymentMetadata {
    paymentType?: string;
    tripId?: number;
}

const TERMINAL_FAILURE_STATUSES = ['failed', 'canceled', 'expired'] as const;

const TRANSACTION_RETURNING_FIELDS = {
    payment_status: schema.transactions.payment_status,
    approval_status: schema.transactions.approval_status,
    user_id: schema.transactions.user_id,
    email: schema.transactions.email,
    first_name: schema.transactions.first_name,
    last_name: schema.transactions.last_name,
    product_type: schema.transactions.product_type,
    coupon_code: schema.transactions.coupon_code,
    product_name: schema.transactions.product_name,
    amount: schema.transactions.amount,
    registration: schema.transactions.registration,
    pub_crawl_signup: schema.transactions.pub_crawl_signup,
    trip_signup: schema.transactions.trip_signup,
    webshop_preorder: schema.transactions.webshop_preorder,
};

function normalizeTripPaymentEventType(value: string | undefined): TripPaymentEventType | null {
    if (value === 'deposit' || value === 'final' || value === 'full') {
        return value;
    }
    return null;
}

export class PaymentService {
    private static getLogger(db: FastifyInstance['db']) {
        return createServiceLogger('finance-service', { domain: 'finance' }, db);
    }

    static async finalizePayment(
        fastify: FastifyInstance,
        paymentId: string,
        newStatus: string,
        metadata: FinanceMolliePaymentMetadata | null | undefined,
        accessToken: string
    ): Promise<void> {
        const nowIso = new Date().toISOString();
        const isPaidTransition = newStatus === 'paid';
        const isFailureTransition = (TERMINAL_FAILURE_STATUSES as readonly string[]).includes(newStatus);

        const statusGuard = isPaidTransition
            ? or(ne(schema.transactions.payment_status, 'paid'), isNull(schema.transactions.payment_status))
            : isFailureTransition
                ? or(
                    notInArray(schema.transactions.payment_status, ['paid', ...TERMINAL_FAILURE_STATUSES]),
                    isNull(schema.transactions.payment_status)
                )
                : or(
                    and(
                        ne(schema.transactions.payment_status, newStatus),
                        ne(schema.transactions.payment_status, 'paid')
                    ),
                    isNull(schema.transactions.payment_status)
                );

        const updatedRows = await fastify.db
            .update(schema.transactions)
            .set({
                payment_status: newStatus,
                updated_at: nowIso,
            })
            .where(and(eq(schema.transactions.mollie_id, paymentId), statusGuard))
            .returning(TRANSACTION_RETURNING_FIELDS);

        const transaction = updatedRows.at(0);

        if (!transaction) {
            const existingRows = await fastify.db
                .select({ payment_status: schema.transactions.payment_status })
                .from(schema.transactions)
                .where(eq(schema.transactions.mollie_id, paymentId))
                .limit(1);

            if (existingRows.length === 0) {
                fastify.log.warn(`[payment-service][payment] Attempted to finalize non-existent transaction: ${paymentId}`);
                await this.getLogger(fastify.db).warn('finance.payment.failed', {
                    actorType: 'webhook',
                    actorLabel: 'Mollie Webhook',
                    resourceType: 'transaction',
                    resourceId: paymentId,
                    resourceLabel: paymentId,
                    errorMessage: `Onbekende transactie bij finaliseren: ${paymentId}`,
                });
            } else {
                fastify.log.info(
                    `[FINANCE] Skipping duplicate/stale status transition for ${paymentId}: current=${existingRows[0]?.payment_status ?? 'null'}, incoming=${newStatus}`
                );
            }
            return;
        }

        fastify.log.info(`[FINANCE] Atomically updated payment status for ${paymentId} -> ${newStatus}`);

        if (isFailureTransition) {
            const regId =
                metadata?.registrationId ||
                transaction.registration ||
                transaction.pub_crawl_signup ||
                transaction.trip_signup ||
                transaction.webshop_preorder;
            const regType =
                metadata?.registrationType ||
                (transaction.registration
                    ? 'event_signup'
                    : transaction.pub_crawl_signup
                        ? 'pub_crawl_signup'
                        : transaction.trip_signup
                            ? 'trip_signup'
                            : transaction.webshop_preorder
                                ? 'webshop_preorder'
                                : undefined);

            if (regId && regType) {
                try {
                    await RegistrationService.updateStatus(
                        fastify.db,
                        fastify.redis,
                        {
                            registrationId: regId,
                            registrationType: regType,
                            status: newStatus,
                        },
                        fastify.log
                    );
                } catch (regErr) {
                    fastify.log.error(
                        { err: regErr },
                        `[payment-service][registration] Failed to update registration status to ${newStatus} for payment ${paymentId}`
                    );
                    await this.getLogger(fastify.db).error('finance.payment.failed', regErr, {
                        resourceType: regType,
                        resourceId: String(regId),
                        metadata: {
                            payment_id: paymentId,
                            new_status: newStatus,
                            stage: 'cancel_registration',
                        },
                    });
                }
            }

            if (transaction.coupon_code) {
                try {
                    await fastify.db.execute(
                        sql`UPDATE coupons SET usage_count = GREATEST(0, usage_count - 1) WHERE UPPER(coupon_code) = UPPER(${transaction.coupon_code})`
                    );
                    fastify.log.info(
                        `[payment-service][coupon] Released coupon ${transaction.coupon_code} for failed/canceled/expired payment ${paymentId}`
                    );
                } catch (couponErr) {
                    fastify.log.error(
                        { err: couponErr },
                        `[payment-service][coupon] Failed to release coupon ${transaction.coupon_code} for payment ${paymentId}`
                    );
                    await this.getLogger(fastify.db).error('finance.payment.failed', couponErr, {
                        resourceType: 'coupon',
                        resourceId: transaction.coupon_code,
                        resourceLabel: transaction.coupon_code,
                        metadata: {
                            payment_id: paymentId,
                            stage: 'release_coupon',
                        },
                    });
                }
            }
            return;
        }

        if (!isPaidTransition) {
            return;
        }

        const userId = metadata?.userId || transaction.user_id;
        const isContribution = !!metadata?.isContribution || transaction.product_type === 'membership';
        const registrationId =
            metadata?.registrationId ||
            transaction.registration ||
            transaction.pub_crawl_signup ||
            transaction.trip_signup ||
            transaction.webshop_preorder;
        const registrationType =
            metadata?.registrationType ||
            (isContribution
                ? 'membership'
                : transaction.trip_signup
                    ? 'trip_signup'
                    : transaction.pub_crawl_signup
                        ? 'pub_crawl_signup'
                        : transaction.webshop_preorder
                            ? 'webshop_preorder'
                            : transaction.registration
                                ? 'event_signup'
                                : undefined);

        if (userId) {
            await CacheInvalidationService.queueInvalidation(fastify.redis, userId);
        }

        let approvalStatus = transaction.approval_status;
        if (approvalStatus === 'auto_approved') {
            let manualApproval = false;
            if (process.env.ENV_NAME === 'acc') {
                manualApproval = true;
            } else {
                try {
                    const flagRows = await fastify.db
                        .select({ is_active: schema.feature_flags.is_active })
                        .from(schema.feature_flags)
                        .where(eq(schema.feature_flags.name, 'manual_approval'))
                        .limit(1);
                    manualApproval = flagRows[0]?.is_active ?? false;
                } catch (authErr) {
                    fastify.log.error(
                        { err: authErr },
                        `[payment-service][manual-approval] Failed to check manual_approval flag: ${authErr instanceof Error ? authErr.message : String(authErr)}`
                    );
                    await this.getLogger(fastify.db).error('finance.payment.failed', authErr, {
                        resourceType: 'transaction',
                        resourceId: paymentId,
                        metadata: { stage: 'manual_approval_flag_lookup' },
                    });
                }
            }

            approvalStatus = isContribution && manualApproval ? 'pending' : 'approved';
            await fastify.db
                .update(schema.transactions)
                .set({
                    approval_status: approvalStatus,
                })
                .where(eq(schema.transactions.mollie_id, paymentId));
        }

        if (approvalStatus === 'approved') {
            await this.processApprovedPayment(fastify, {
                paymentId,
                metadata,
                registrationId,
                registrationType,
                userId,
                accessToken,
                isContribution,
                transaction,
            });
        } else {
            fastify.log.info(`[payment-service][approval] Payment ${paymentId} is PAID but pending manual approval.`);
        }
    }

    private static async processApprovedPayment(
        fastify: FastifyInstance,
        context: {
            paymentId: string;
            metadata: FinanceMolliePaymentMetadata | null | undefined;
            registrationId?: string | number | null;
            registrationType?: string | null;
            userId?: string | null;
            accessToken?: string | null;
            isContribution: boolean;
            transaction: {
                payment_status: string | null;
                approval_status: string | null;
                user_id: string | null;
                email: string | null;
                first_name: string | null;
                last_name: string | null;
                product_type: string | null;
                product_name?: string | null;
                amount?: string | number | null;
            };
        }
    ) {
        const { paymentId, metadata, registrationId, registrationType, userId, accessToken, isContribution, transaction } =
            context;
        const financeLogger = this.getLogger(fastify.db);

        let registrationUpdateFailed = false;
        if (registrationId && registrationType) {
            try {
                await RegistrationService.updateStatus(
                    fastify.db,
                    fastify.redis,
                    {
                        registrationId,
                        registrationType,
                        paymentType: metadata?.paymentType,
                    },
                    fastify.log
                );
            } catch (regErr) {
                registrationUpdateFailed = true;
                fastify.log.error(
                    { err: regErr },
                    `[payment-service][registration] Failed to update registration for ${paymentId}`
                );
                await financeLogger.error('finance.payment.failed', regErr, {
                    resource: {
                        type: 'payment',
                        id: paymentId,
                        label: transaction.product_name || paymentId,
                    },
                    metadata: {
                        payment_id: paymentId,
                        registration_type: registrationType,
                        registration_id: registrationId,
                    },
                });
            }
        }

        if (!registrationUpdateFailed) {
            let contextStr = isContribution ? 'lidmaatschap' : 'betaling';
            let logType = isContribution ? 'system_membership_payment' : 'system_payment_succeeded';
            let idPayload: Record<string, unknown> = {};

            if (registrationId && registrationType === 'event_signup') {
                contextStr = 'activiteit';
                logType = 'system_event_signup_payment';
                idPayload = { id: Number(registrationId) };
            } else if (registrationId && registrationType === 'trip_signup') {
                contextStr = 'reis';
                logType = 'system_trip_signup_payment';
                idPayload = { signup_id: Number(registrationId) };
            } else if (registrationId && registrationType === 'webshop_preorder') {
                contextStr = 'webshop';
                logType = 'system_webshop_preorder_payment';
                idPayload = { preorder_id: Number(registrationId) };
            } else if (registrationId && registrationType === 'pub_crawl_signup') {
                contextStr = 'kroegentocht';
                logType = 'system_pub_crawl_signup_payment';
                idPayload = { signup_id: Number(registrationId) };
            } else if (registrationId && registrationType) {
                contextStr = registrationType;
                idPayload = { registration_id: Number(registrationId) };
            }

            const payerName =
                `${transaction.first_name || metadata?.firstName || ''} ${transaction.last_name || metadata?.lastName || ''}`.trim() ||
                'Onbekend';
            const effectiveResourceType = registrationType || (isContribution ? 'membership' : 'transaction');
            const effectiveResourceId =
                registrationId !== undefined && registrationId !== null ? String(registrationId) : paymentId;
            const resourceLabel = transaction.product_name
                ? `${transaction.product_name} - ${payerName}`
                : registrationId
                    ? `${contextStr} #${registrationId}`
                    : `${contextStr} ${paymentId}`;

            await financeLogger.logEvent({
                action: 'finance.payment.succeeded',
                legacyType: logType,
                actorType: paymentId.startsWith('free_') ? 'system' : 'webhook',
                actorLabel: paymentId.startsWith('free_') ? 'Systeem' : 'Mollie Webhook',
                resource: {
                    type: effectiveResourceType,
                    id: effectiveResourceId,
                    label: resourceLabel,
                },
                metadata: {
                    context: contextStr,
                    payment_id: paymentId,
                    email: transaction.email || metadata?.email || null,
                    naam: payerName,
                    product: transaction.product_name || null,
                    amount:
                        transaction.amount !== null && transaction.amount !== undefined
                            ? Number(transaction.amount)
                            : null,
                    ...idPayload,
                    details: 'Betaling ontvangen via Mollie. Status bijgewerkt.',
                },
            });
            fastify.log.info(`[payment-service][audit-log] Logged success payment event ${logType} for ${paymentId}`);
        }

        let qrToken: string | undefined = undefined;
        if (registrationId && registrationType === 'event_signup') {
            try {
                const qrRows = await fastify.db
                    .select({ qr_token: schema.event_signups.qr_token })
                    .from(schema.event_signups)
                    .where(eq(schema.event_signups.id, Number(registrationId)))
                    .limit(1);
                qrToken = qrRows[0]?.qr_token || undefined;
            } catch (qrErr) {
                fastify.log.error(
                    { err: qrErr },
                    `[payment-service][qr] Failed to fetch QR token for registration ${registrationId}`
                );
                await financeLogger.error('finance.payment.failed', qrErr, {
                    resourceType: 'event_signup',
                    resourceId: String(registrationId),
                    metadata: { payment_id: paymentId, stage: 'fetch_qr_token' },
                });
            }
        }

        if (registrationType === 'webshop_preorder') {
            fastify.log.info(
                `[payment-service][event] Skipping PAYMENT_SUCCESS stream publish for webshop_preorder ${paymentId}`
            );
            return;
        }

        const eventData = {
            event: 'PAYMENT_SUCCESS',
            userId: userId || null,
            paymentId,
            email: transaction.email || metadata?.email || null,
            registrationId: registrationId || null,
            registrationType: registrationType || undefined,
            paymentType: normalizeTripPaymentEventType(metadata?.paymentType),
            isContribution,
            isNewMember: !userId && isContribution,
            qrToken: qrToken || null,
            accessToken: accessToken || null,
            firstName: transaction.first_name || metadata?.firstName || null,
            lastName: transaction.last_name || metadata?.lastName || null,
            phoneNumber: metadata?.phoneNumber || null,
            dateOfBirth: metadata?.dateOfBirth || null,
            timestamp: new Date().toISOString(),
        };

        try {
            const validatedEvent = PaymentSuccessEventSchema.parse(eventData);
            await fastify.redis.xadd(
                'v7:events',
                'MAXLEN',
                '~',
                '10000',
                '*',
                'payload',
                JSON.stringify(validatedEvent)
            );
            fastify.log.info(`[payment-service][event] Published PAYMENT_SUCCESS event for ${paymentId}`);
        } catch (eventErr) {
            fastify.log.error({ err: eventErr }, `[payment-service][event] Event validation failed for ${paymentId}`);
            await financeLogger.error('finance.payment.failed', eventErr, {
                resource: {
                    type: 'payment',
                    id: paymentId,
                    label: transaction.product_name || paymentId,
                },
                metadata: {
                    payment_id: paymentId,
                    phase: 'event_validation',
                },
            });
        }
    }
}
