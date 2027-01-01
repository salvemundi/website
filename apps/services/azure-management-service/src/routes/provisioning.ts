import { type FastifyInstance } from 'fastify';
import { getCorrelationId } from '@salvemundi/logging';
import { ProvisionWorkerService } from '../services/provision-worker.js';
import { verifyInternalToken } from '../middleware/auth.js';

export default async function provisioningRoutes(fastify: FastifyInstance) {
    fastify.post('/user', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const { email, firstName, lastName, phoneNumber, dateOfBirth, paymentId } = request.body as Record<string, string | undefined>;

        if (!email || !firstName || !lastName) {
            return reply.status(400).send({ error: 'Missing required fields (email, firstName, lastName)' });
        }

        try {
            await ProvisionWorkerService.queueProvisioning(fastify.redis, {
                email,
                firstName,
                lastName,
                phoneNumber,
                dateOfBirth,
                paymentId,
                correlationId: getCorrelationId(),
            });

            return reply.status(202).send({
                success: true,
                message: 'Provisioning task queued successfully. The account will be created and welcome email sent shortly.'
            });
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            request.log.error({ paymentId: paymentId ?? null, err: msg }, '[PROVISIONING] Failed to queue provisioning task');
            return reply.status(500).send({ error: 'Failed to queue provisioning task' });
        }
    });
}