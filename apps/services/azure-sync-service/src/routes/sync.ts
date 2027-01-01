import { type FastifyInstance } from 'fastify';
import { SyncJob } from '../services/sync/sync-job.js';
import { TokenService } from '../services/token.service.js';
import { azureSyncRunSchema, azureUserIdParamSchema } from '@salvemundi/validations';
import { parseOrReply400 } from '@salvemundi/validations/fastify';
import { SYNC_REDIS_KEY, SYNC_ABORT_KEY, DEFAULT_SYNC_STATUS } from '../services/sync/sync-types.js';
import { verifyInternalToken } from '../middleware/auth.js';

export default async function syncRoutes(fastify: FastifyInstance) {
    fastify.post('/run', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const parsed = parseOrReply400(azureSyncRunSchema, request.body, reply);
        if (!parsed) return;

        try {
            SyncJob.run(fastify.redis, parsed).catch((error: unknown) => {
                const message = error instanceof Error ? error.message : String(error);
                request.log.error(`[SYNC] Full job failed: ${message}`);
            });

            return { message: 'Sync job started' };
        } catch (error: unknown) {
            const err = error as { stack?: string; message?: string };
            request.log.error(`[SYNC] Failed to start job: ${err.stack || err.message || String(error)}`);
            return reply.status(500).send({
                error: 'Failed to start sync job',
                details: err.message || String(error)
            });
        }
    });

    fastify.post('/run/:userId', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        const parsedParams = parseOrReply400(azureUserIdParamSchema, request.params, reply);
        if (!parsedParams) return;

        const parsedOptions = parseOrReply400(azureSyncRunSchema, request.body, reply);
        if (!parsedOptions) return;

        try {
            const accessToken = await TokenService.getAccessToken(fastify.redis);
            await SyncJob.syncByEntraId(fastify.redis, parsedParams.userId, accessToken, parsedOptions);
            return { message: `Sync for Entra ID ${parsedParams.userId} completed` };
        } catch (error: unknown) {
            const err = error as { stack?: string; message?: string };
            const errMsg = err.message || (typeof error === 'string' ? error : 'Onbekende fout');
            const errStack = err.stack || errMsg;
            request.log.error(`[SYNC] Failed to sync user ${parsedParams.userId}: ${errStack}`);
            return reply.status(500).send({
                error: 'Failed to sync user',
                details: errMsg
            });
        }
    });

    fastify.post('/reset', { preHandler: [verifyInternalToken] }, async (request, reply) => {
        try {
            await Promise.all([
                fastify.redis.set(SYNC_REDIS_KEY, JSON.stringify(DEFAULT_SYNC_STATUS), 'EX', 86400 * 7),
                fastify.redis.del(SYNC_ABORT_KEY)
            ]);
            return { message: 'Sync status reset to idle' };
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            request.log.error(`[SYNC] Failed to reset status: ${message}`);
            return reply.status(500).send({ error: 'Failed to reset sync status' });
        }
    });

    fastify.get('/status', { preHandler: [verifyInternalToken] }, async (_request, _reply) => {
        return SyncJob.getStatus(fastify.redis);
    });

    await Promise.resolve();
}
