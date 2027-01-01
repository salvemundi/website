import { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import { mollieWebhookSchema, type MolliePaymentMetadata } from '@salvemundi/validations';
import { parseOrReply400 } from '@salvemundi/validations/fastify';
import { timingSafeCompare } from '@salvemundi/validations/security';
import { getMollieClient } from '../services/mollie.service.js';
import { PaymentService } from '../services/payment.service.js';
import { getFinanceLogger } from '../utils/logger.js';
import { schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';

async function verifyMollieWebhook(request: FastifyRequest<{ Querystring: { token?: string } }>, reply: FastifyReply) {
    const webhookSecret = process.env.MOLLIE_WEBHOOK_SECRET;
    if (!webhookSecret) {
        request.log.error('[FINANCE] MOLLIE_WEBHOOK_SECRET is NOT SET. Webhook processing disabled for security.');
        await getFinanceLogger(request.server.db).logEvent({
            action: 'finance.webhook.failed',
            severity: 'critical',
            outcome: 'failure',
            error: new Error('MOLLIE_WEBHOOK_SECRET is not configured'),
            actorType: 'webhook',
            actorLabel: 'Mollie Webhook',
            resourceType: 'webhook',
            resourceId: 'mollie',
            resourceLabel: 'mollie'
        });
        return reply.status(500).send({ error: 'Webhook secret not configured' });
    }

    const headerSecretRaw = request.headers['x-webhook-secret'];
    const headerSecret = Array.isArray(headerSecretRaw) ? headerSecretRaw[0] : headerSecretRaw;
    const queryToken = request.query.token;

    const authHeader = request.headers.authorization;
    const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    const providedBearer = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    const hasValidBearer = Boolean(internalToken && providedBearer && timingSafeCompare(providedBearer, internalToken));

    const isAuthorized = hasValidBearer ||
        timingSafeCompare(headerSecret || '', webhookSecret) ||
        timingSafeCompare(queryToken || '', webhookSecret);

    if (!isAuthorized) {
        return reply.status(401).send({ error: 'Unauthorized' });
    }
}

export default async function mollieRoutes(fastify: FastifyInstance) {
    await Promise.resolve();

    fastify.post<{ Querystring: { token?: string } }>('/webhook/mollie', { preHandler: [verifyMollieWebhook] }, async (request, reply) => {
        const parsed = parseOrReply400(mollieWebhookSchema, request.body, reply);
        if (!parsed) return;
        const { id } = parsed;

        request.log.info({ paymentId: id }, `[FINANCE] Received Mollie webhook for payment ${id}`);

        try {
            const mollie = getMollieClient();
            const payment = await mollie.payments.get(id);

            const metadata = payment.metadata as MolliePaymentMetadata;

            const txResult = await fastify.db
                .select({ access_token: schema.transactions.access_token })
                .from(schema.transactions)
                .where(eq(schema.transactions.mollie_id, id))
                .limit(1)
                .then((res: any[]) => res[0]);
            const accessToken = txResult?.access_token || '';

            await PaymentService.finalizePayment(
                fastify,
                id,
                payment.status,
                metadata,
                accessToken
            );

            if (['failed', 'canceled', 'expired'].includes(payment.status)) {
                request.log.info({ paymentId: id, status: payment.status }, `[FINANCE] Payment ${id} failed with status: ${payment.status}.`);
            }

            return { success: true };
        } catch (error: unknown) {
            request.log.error({ err: error, paymentId: id }, `[FINANCE] Error processing webhook ${id}`);
            await getFinanceLogger(fastify.db).error('finance.webhook.failed', error, {
                actorType: 'webhook',
                actorLabel: 'Mollie Webhook',
                resourceType: 'payment',
                resourceId: id,
                resourceLabel: id,
                metadata: { payment_id: id }
            });
            return reply.status(500).send({ error: 'Internal processing error' });
        }
    });
}