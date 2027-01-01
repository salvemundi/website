import { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { db, schema } from '@salvemundi/db';
import { azureGroupOwnerSchema, azureUserIdParamSchema } from '@salvemundi/validations';
import { parseOrReply400 } from '@salvemundi/validations/fastify';
import { eq } from 'drizzle-orm';
import { TokenService } from '../services/token.service.js';
import { GraphService } from '../services/graph.service.js';
import { verifyInternalToken } from '../middleware/auth.js';

type GroupMutationScope = 'members' | 'owners';

function normalizeEnvValue(raw: string | undefined): string | null {
    const normalized = (raw || '').replace(/^"|"$/g, '').trim();
    return normalized || null;
}

async function isAllowedGroup(groupId: string, scope: GroupMutationScope): Promise<boolean> {
    const normalizedGroupId = groupId.trim();
    if (!normalizedGroupId) return false;

    if (scope === 'members') {
        const membershipGroupIds = [
            normalizeEnvValue(process.env.AZURE_ACTIVE_LID_GROUP_ID),
            normalizeEnvValue(process.env.AZURE_EXPIRED_LID_GROUP_ID),
        ].filter((id): id is string => Boolean(id));

        if (membershipGroupIds.includes(normalizedGroupId)) {
            return true;
        }
    }

    const matchingCommittee = await db
        .select({ id: schema.committees.id })
        .from(schema.committees)
        .where(eq(schema.committees.azure_group_id, normalizedGroupId))
        .limit(1);

    return matchingCommittee.length > 0;
}

function requireAllowedGroup(scope: GroupMutationScope) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
        const { groupId } = request.params as { groupId?: string };
        if (!groupId || !(await isAllowedGroup(groupId, scope))) {
            request.log.warn({ groupId, scope }, 'Rejected mutation for disallowed Azure group');
            return reply.status(403).send({ error: 'Forbidden: Group is not in the allowed management scope' });
        }
    };
}

export default async function groupRoutes(fastify: FastifyInstance) {
    fastify.post('/:groupId/members', { preHandler: [verifyInternalToken, requireAllowedGroup('members')] }, async (request, reply) => {
        const { groupId } = request.params as { groupId: string };
        const parsedBody = parseOrReply400(azureGroupOwnerSchema, request.body, reply);
        if (!parsedBody) return;
        const { userId } = parsedBody;

        try {
            const token = await TokenService.getAccessToken(fastify.redis);
            await GraphService.addGroupMember(groupId, userId, token);
            return { success: true, message: 'Member added to Azure group' };
        } catch (error: unknown) {
            const err = error as { message?: string; statusCode?: number };
            const msg = err.message || '';
            if (msg.includes('already exist') || msg.includes('already exists') || (err.statusCode === 400 && msg.includes('object references'))) {
                return { success: true, message: 'User is already a member of this group' };
            }

            request.log.error({ groupId, userId, error }, 'Failed to add group member');
            return reply.status(500).send({ error: 'Failed to add member to Azure group', details: msg });
        }
    });

    fastify.delete('/:groupId/members/:userId', { preHandler: [verifyInternalToken, requireAllowedGroup('members')] }, async (request, reply) => {
        const { groupId } = request.params as { groupId: string };
        const parsedParams = parseOrReply400(azureUserIdParamSchema, request.params, reply);
        if (!parsedParams) return;
        const { userId } = parsedParams;

        try {
            const token = await TokenService.getAccessToken(fastify.redis);
            await GraphService.removeGroupMember(groupId, userId, token);
            return { success: true, message: 'Member removed from Azure group' };
        } catch (error: unknown) {
            const err = error as { message?: string; statusCode?: number };
            const msg = err.message || '';
            if (err.statusCode === 404 || msg.includes('does not exist') || msg.includes('not found')) {
                return { success: true, message: 'User was not a member of this group' };
            }

            request.log.error({ groupId, userId, error }, 'Failed to remove group member');
            return reply.status(500).send({ error: 'Failed to remove member from Azure group', details: msg });
        }
    });

    fastify.post('/:groupId/owners', { preHandler: [verifyInternalToken, requireAllowedGroup('owners')] }, async (request, reply) => {
        const { groupId } = request.params as { groupId: string };
        const parsedBody = parseOrReply400(azureGroupOwnerSchema, request.body, reply);
        if (!parsedBody) return;
        const { userId } = parsedBody;

        try {
            const token = await TokenService.getAccessToken(fastify.redis);
            await GraphService.addGroupOwner(groupId, userId, token);
            return { success: true, message: 'Owner added to Azure group' };
        } catch (error: unknown) {
            const err = error as { message?: string };
            const msg = err.message || '';
            if (msg.includes('already exist') || msg.includes('already exists')) {
                return { success: true, message: 'User is already an owner of this group' };
            }
            request.log.error({ groupId, userId, error }, 'Failed to add group owner');
            return reply.status(500).send({ error: 'Failed to add owner', details: msg });
        }
    });

    fastify.delete('/:groupId/owners/:userId', { preHandler: [verifyInternalToken, requireAllowedGroup('owners')] }, async (request, reply) => {
        const { groupId } = request.params as { groupId: string };
        const parsedParams = parseOrReply400(azureUserIdParamSchema, request.params, reply);
        if (!parsedParams) return;
        const { userId } = parsedParams;

        try {
            const token = await TokenService.getAccessToken(fastify.redis);
            await GraphService.removeGroupOwner(groupId, userId, token);
            return { success: true, message: 'Owner removed from Azure group' };
        } catch (error: unknown) {
            const err = error as { message?: string; statusCode?: number };
            const msg = err.message || '';
            if (err.statusCode === 404 || msg.includes('does not exist')) {
                return { success: true, message: 'User was not an owner of this group' };
            }
            request.log.error({ groupId, userId, error }, 'Failed to remove owner');
            return reply.status(500).send({ error: 'Failed to remove owner', details: msg });
        }
    });
}