import { type FastifyInstance } from 'fastify';
import { MailRequestSchema, sendTripGroupingMailSchema } from '@salvemundi/validations';
import { MailWorkerService } from '../services/mail-worker.js';
import { queueTripGroupingMails } from '../services/trip-grouping-mail.service.js';
import { verifyInternalToken } from '../middleware/auth.js';
import { mailLogger } from '../utils/logger.js';
import { z } from 'zod';

const BulkMailRequestSchema = z.object({
    to: z.array(z.object({
        email: z.string().email(),
        name: z.string()
    })),
    subject: z.string(),
    template: z.string(),
    data: z.record(z.string(), z.any()).optional()
});

export default async function mailRoutes(fastify: FastifyInstance) {
    await Promise.resolve();

    fastify.post('/send', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const validation = MailRequestSchema.safeParse(request.body);

        if (!validation.success) {
            return reply.status(400).send({
                error: 'Invalid payload',
                details: validation.error.format()
            });
        }

        const { to, templateId, data } = validation.data;

        try {
            await MailWorkerService.queueMail(fastify.redis, to, templateId, (data || {}) as Record<string, unknown>);
            return { success: true, message: 'Email queued for delivery' };
        } catch (error: unknown) {
            const err = error instanceof Error ? error : new Error(String(error));
            fastify.log.error(err, `[MAIL] Failed to queue email for template ${templateId}`);
            await mailLogger.error('mail.message.failed', err, {
                resourceType: 'email',
                resourceId: templateId,
                resourceLabel: templateId,
                metadata: { stage: 'enqueue', emailadres: to }
            });
            return reply.status(500).send({ error: 'Failed to queue email' });
        }
    });

    fastify.post('/send-bulk', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const validation = BulkMailRequestSchema.safeParse(request.body);

        if (!validation.success) {
            return reply.status(400).send({
                error: 'Invalid payload',
                details: validation.error.format()
            });
        }

        const { to, subject, template, data } = validation.data;

        try {
            for (const recipient of to) {
                const firstName = recipient.name.split(' ')[0] || 'reiziger';
                const mailData = {
                    ...(data || {}),
                    firstName,
                    name: recipient.name,
                    subject
                };

                await MailWorkerService.queueMail(
                    fastify.redis,
                    recipient.email,
                    template,
                    mailData
                );
            }

            return { success: true, message: `Queued ${to.length} emails for delivery` };
        } catch (error: unknown) {
            const err = error instanceof Error ? error : new Error(String(error));
            fastify.log.error(err, '[MAIL] Failed to queue bulk emails');
            await mailLogger.error('mail.message.failed', err, {
                resourceType: 'email',
                resourceId: template,
                resourceLabel: template,
                metadata: { stage: 'enqueue_bulk', recipient_count: to.length }
            });
            return reply.status(500).send({ error: 'Failed to queue bulk emails' });
        }
    });

    fastify.post('/trip-grouping', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const validation = sendTripGroupingMailSchema.safeParse(request.body);

        if (!validation.success) {
            return reply.status(400).send({
                error: 'Invalid payload',
                details: validation.error.format()
            });
        }

        try {
            const result = await queueTripGroupingMails(fastify.redis, validation.data);
            if (!result) {
                return reply.status(404).send({ error: 'Reis niet gevonden.' });
            }

            return {
                success: true,
                tripName: result.tripName,
                queuedCount: result.queuedCount,
                withoutRoomCount: result.withoutRoomCount,
                withoutBusCount: result.withoutBusCount,
            };
        } catch (error: unknown) {
            const err = error instanceof Error ? error : new Error(String(error));
            fastify.log.error(err, '[MAIL] Failed to queue trip grouping emails');
            await mailLogger.error('mail.message.failed', err, {
                resourceType: 'trip',
                resourceId: String(validation.data.tripId),
                resourceLabel: `Reis #${validation.data.tripId}`,
                metadata: { stage: 'enqueue_trip_grouping', audience: validation.data.audience }
            });
            return reply.status(500).send({ error: 'Verzenden van indelingsmails mislukt.' });
        }
    });
}
