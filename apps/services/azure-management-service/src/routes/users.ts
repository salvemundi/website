import { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import { dateOfBirthSchema } from '@salvemundi/validations';
import { TokenService } from '../services/token.service.js';
import { GraphService } from '../services/graph.service.js';
import { verifyInternalToken } from '../middleware/auth.js';

const updateUserBodySchema = z.object({
    displayName: z.string().trim().min(1).optional(),
    phoneNumber: z.string().trim().min(1).optional().nullable(),
    dateOfBirth: dateOfBirthSchema.optional().nullable(),
    onlyIfDateOfBirthEmpty: z.boolean().optional(),
    membershipExpiry: z.string().trim().min(1).optional(),
    originalPaymentDate: z.string().trim().min(1).optional(),
    userPrincipalName: z.string().trim().min(1).optional(),
    mail: z.string().trim().min(1).optional(),
});

export default async function userRoutes(fastify: FastifyInstance) {
    fastify.patch('/:entraId', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const { entraId } = request.params as { entraId: string };
        const parsedBody = updateUserBodySchema.safeParse(request.body ?? {});
        if (!parsedBody.success) {
            return reply.status(400).send({
                error: 'Ongeldige gebruikersgegevens',
                details: parsedBody.error.issues[0]?.message ?? 'Validatiefout',
            });
        }

        const {
            displayName,
            phoneNumber,
            dateOfBirth,
            onlyIfDateOfBirthEmpty,
            membershipExpiry,
            originalPaymentDate,
            userPrincipalName,
            mail,
        } = parsedBody.data;

        try {
            const token = await TokenService.getAccessToken(fastify.redis);

            if (onlyIfDateOfBirthEmpty && dateOfBirth) {
                const existingDateOfBirth = await GraphService.getUserDateOfBirth(entraId, token);
                if (existingDateOfBirth) {
                    return reply.status(409).send({
                        error: 'Geboortedatum is al ingesteld in Microsoft Entra ID.',
                        code: 'DATE_OF_BIRTH_ALREADY_SET',
                    });
                }
            }

            await GraphService.updateUser(entraId, token, {
                displayName,
                phoneNumber: phoneNumber ?? undefined,
                dateOfBirth: dateOfBirth ?? undefined,
                membershipExpiry,
                originalPaymentDate,
                userPrincipalName,
                mail,
            });
            return { success: true, message: 'User updated in Microsoft Entra ID' };
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            request.log.error({ entraId, err: message }, '[USERS] Failed to update user');
            return reply.status(500).send({ error: 'Failed to update user in Azure AD', details: message });
        }
    });

    fastify.get('/:entraId/groups', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const { entraId } = request.params as { entraId: string };

        try {
            const token = await TokenService.getAccessToken(fastify.redis);
            const groups = await GraphService.getUserGroups(entraId, token);
            return { success: true, groups };
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            request.log.error({ entraId, err: message }, '[USERS] Failed to fetch groups for user');
            return reply.status(500).send({ error: 'Failed to fetch groups', details: message });
        }
    });

    fastify.put('/:entraId/photo', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const { entraId } = request.params as { entraId: string };

        try {
            const data = await request.file();
            if (!data) {
                return reply.status(400).send({ error: 'No photo provided' });
            }

            const buffer = await data.toBuffer();
            const token = await TokenService.getAccessToken(fastify.redis);

            await GraphService.updateUserPhoto(entraId, buffer, token);

            return { success: true, message: 'Photo updated in Microsoft Entra ID' };
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            request.log.error({ entraId, err: message }, '[USERS] Failed to update photo for user');
            return reply.status(500).send({ error: 'Failed to update photo in Azure AD', details: message });
        }
    });
}