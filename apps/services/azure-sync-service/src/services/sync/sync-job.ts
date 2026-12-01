import { safeConsoleError, logInfo } from '../../utils/logger.js';
import { GraphService, type AzureUser } from '../graph.service.js';
import { TokenService } from '../token.service.js';
import { type Redis } from 'ioredis';
import { db } from '@salvemundi/db';
import { cleanupExpiredLogs, logEvent } from '@salvemundi/logging';
import {
    type SyncStatus, type SyncOptions, type SyncContext,
    SYNC_REDIS_KEY, SYNC_ABORT_KEY, GROUP_ACTIVE_LID,
    getInitialStatus
} from './sync-types.js';
import { getSyncStatus, persistSyncStatus, shouldExcludeUser } from './sync-helpers.js';
import { SyncProcessor } from './sync-processor.js';
import { SyncCache } from './sync-cache.js';
import { DbService } from '../db.service.js';

export class SyncJob {
    static async getStatus(redis: Redis): Promise<SyncStatus> {
        return await getSyncStatus(redis);
    }

    static async run(redis: Redis, options: SyncOptions = { fields: [] }) {
        const jobId = Math.random().toString(36).substring(2, 11);
        if (!options.fields?.length) {
            options.fields = ['status', 'membership_status', 'membership_expiry', 'committees', 'profile_photo', 'geboortedatum', 'phone_number', 'originele_betaaldatum'];
        }

        const current = await getSyncStatus(redis);
        if (current.active && current.status === 'running') {
            const lastHeartbeat = current.lastHeartbeat ? new Date(current.lastHeartbeat).getTime() : 0;
            if (Date.now() - lastHeartbeat < 300000) return;
        }

        if (!options.silent) logInfo(`[sync-job.ts][run] [${jobId}] Starting BULK synchronization job...`);
        await redis.del(SYNC_ABORT_KEY);

        try {
            const token = await TokenService.getAccessToken(redis);

            if (!options.silent) logInfo(`[sync-job.ts][run] [${jobId}] Step 1: Fetching users & group data...`);
            const [azureUsers, { committees, committeeCache, committeeByIdCache }, { allLeden, userCacheByEntra }, { membershipCache }] = await Promise.all([
                GraphService.getAllUsers(),
                SyncCache.getCommittees(),
                SyncCache.getUsers(),
                SyncCache.getMemberships()
            ]);

            const [mainMembershipState, membershipMap] = await Promise.all([
                SyncCache.getMainMembershipState(),
                SyncCache.getAzureMembershipMap(
                    committees.filter((c): c is typeof c & { azure_group_id: string } => typeof c.azure_group_id === 'string').map(c => c.azure_group_id),
                    committeeCache
                )
            ]);

            const status: SyncStatus = {
                ...getInitialStatus(), jobId, active: true, status: 'running',
                total: azureUsers.length, startTime: new Date().toISOString(), lastHeartbeat: new Date().toISOString(),
                successfulUsers: [],
                createdUsers: [],
                warnings: [],
                missingData: [],
                errors: [],
                excludedUsers: [],
                successCount: 0,
                createdCount: 0,
                warningCount: 0,
                missingDataCount: 0,
                errorCount: 0,
                excludedCount: 0,
                processed: 0
            };

            const ctx: SyncContext & { membershipMap: Map<string, Map<number, boolean>> } = {
                redis,
                status,
                options,
                token,
                committeeCache,
                committeeByIdCache,
                ownerCache: new Map(),
                userCacheByEntra,
                membershipCache,
                membershipMap,
                mainMembershipState
            };

            await redis.set(SYNC_REDIS_KEY, JSON.stringify(status), 'EX', 86400 * 7);

            let usersToProcess = azureUsers;
            if (options.activeOnly) {
                usersToProcess = azureUsers.filter(u => ctx.mainMembershipState.get(u.id)?.has(GROUP_ACTIVE_LID));
                status.excludedCount = azureUsers.length - usersToProcess.length;
                status.total = usersToProcess.length;
                await persistSyncStatus(redis, status);
            }

            const CHUNK_SIZE = 50;
            for (let i = 0; i < usersToProcess.length; i += CHUNK_SIZE) {
                if (await redis.get(SYNC_ABORT_KEY)) {
                    status.active = false; status.status = 'aborted'; status.endTime = new Date().toISOString();
                    await Promise.all([persistSyncStatus(redis, status, false), redis.del(SYNC_ABORT_KEY)]);
                    return;
                }

                const chunk = usersToProcess.slice(i, i + CHUNK_SIZE);
                if (options.fields.includes('profile_photo')) {
                    ctx.photoCache = await GraphService.getUserPhotosBatch(chunk.map(u => u.id));
                }

                await Promise.all(chunk.map(async (aUser) => {
                    const email = (aUser.mail || aUser.userPrincipalName || 'Unknown').toLowerCase();
                    if (shouldExcludeUser(email)) {
                        status.excludedCount++; status.excludedUsers.push({ email }); status.processed++;
                    } else {
                        try {
                            await SyncProcessor.syncUserOptimized(ctx, aUser);
                            status.processed++;
                        } catch (error) {
                            status.errorCount++; status.processed++;
                            status.errors.push({ email, message: error instanceof Error ? error.message : String(error), timestamp: new Date().toISOString() });
                        }
                    }
                }));

                status.lastHeartbeat = new Date().toISOString();
                ctx.token = await TokenService.getAccessToken(redis);
                await persistSyncStatus(redis, status);
            }

            const azureUserIds = new Set(azureUsers.map(u => u.id));
            for (const dUser of allLeden as unknown as Array<{ email: string | null; entra_id?: string | null }>) {
                if (dUser.entra_id && !azureUserIds.has(dUser.entra_id)) {
                    status.warningCount++;
                    status.warnings.push({ email: (dUser.email || 'Onbekend').toLowerCase(), message: 'Niet gevonden in Azure AD.' });
                }
            }

            status.active = false; status.status = 'completed'; status.endTime = new Date().toISOString();
            await persistSyncStatus(redis, status);
            await this.logSummary(jobId, status);
        } catch (error) {
            safeConsoleError(`[sync-job.ts][run] [${jobId}] Fatal error:`, error);
            const s = await getSyncStatus(redis);
            s.active = false; s.status = 'failed'; s.endTime = new Date().toISOString();
            s.fatalError = { message: error instanceof Error ? error.message : String(error) };
            await persistSyncStatus(redis, s);
            await logEvent(
                {
                    action: 'sync.job.failed',
                    actorType: 'service',
                    actorLabel: 'azure-sync-service',
                    resourceType: 'sync_job',
                    resourceId: jobId,
                    resourceLabel: jobId,
                    error,
                    metadata: {
                        job_id: jobId,
                        processed: s.processed,
                        errors: s.errorCount,
                    },
                },
                db
            );
        }
    }

    static async syncByEntraId(redis: Redis, entraId: string, token: string, options: SyncOptions = { fields: [] }) {
        if (!options.fields?.length) {
            options.fields = ['status', 'membership_status', 'membership_expiry', 'committees', 'profile_photo', 'geboortedatum', 'phone_number', 'originele_betaaldatum'];
        }

        let actualEntraId = entraId;
        const dbUser = await DbService.getUserById(entraId);
        const dbEntraId = dbUser?.entra_id;
        if (dbEntraId) {
            actualEntraId = dbEntraId;
        }

        const [{ committeeCache, committeeByIdCache }, { userCacheByEntra }, { membershipCache }] = await Promise.all([
            SyncCache.getCommittees(),
            SyncCache.getUsers(),
            SyncCache.getMemberships()
        ]);

        const aUser = await GraphService.getUser(actualEntraId) as unknown as AzureUser | null;
        if (!aUser) throw new Error(`Entra ID ${actualEntraId} niet gevonden.`);

        const userGroups = await GraphService.getUserGroups(aUser.id);
        const userMap = new Map<number, boolean>();
        for (const group of userGroups) {
            const dComm = committeeCache.get(group.id);
            if (dComm && typeof dComm.id === 'number') {
                const owners = await GraphService.getGroupOwners(group.id);
                userMap.set(dComm.id, owners.includes(aUser.id));
            }
        }

        const membershipMap = new Map([[aUser.id, userMap]]);
        const mainMembershipState = await SyncCache.getMainMembershipState(entraId);

        const status: SyncStatus = { ...getInitialStatus(), active: true, status: 'running', total: 1, jobId: `single-${entraId}`, startTime: new Date().toISOString() };
        const ctx: SyncContext & { membershipMap: Map<string, Map<number, boolean>> } = {
            redis,
            status,
            options,
            token,
            committeeCache,
            committeeByIdCache,
            ownerCache: new Map(),
            userCacheByEntra,
            membershipCache,
            membershipMap,
            mainMembershipState
        };

        if (options.activeOnly && !mainMembershipState.get(entraId)?.has(GROUP_ACTIVE_LID)) {
            status.active = false; status.status = 'completed'; status.excludedCount = 1; status.endTime = new Date().toISOString();
            return await persistSyncStatus(redis, status, false);
        }

        try {
            await SyncProcessor.syncUserOptimized(ctx, aUser);
            status.processed++; status.active = false; status.status = 'completed'; status.endTime = new Date().toISOString();
            await persistSyncStatus(redis, status, false);
        } catch (error) {
            status.active = false; status.status = 'failed'; status.endTime = new Date().toISOString(); status.errorCount = 1;
            status.errors.push({ email: aUser.mail || aUser.userPrincipalName, message: error instanceof Error ? error.message : String(error), timestamp: new Date().toISOString() });
            await persistSyncStatus(redis, status, false);
            throw error;
        }
    }

    static async logSummary(
        jobId: string,
        status: Pick<SyncStatus, 'movedActiveCount' | 'movedExpiredCount' | 'errorCount' | 'processed' | 'startTime'> &
            Partial<Pick<SyncStatus, 'movedActiveUsers' | 'movedExpiredUsers'>>
    ): Promise<void> {
        const movedActive = status.movedActiveCount;
        const movedExpired = status.movedExpiredCount;
        const errors = status.errorCount;

        if (movedActive > 0 || movedExpired > 0 || errors > 0) {
            await logEvent(
                {
                    action: errors > 0 ? 'sync.job.failed' : 'sync.job.completed',
                    actorType: 'service',
                    actorLabel: 'azure-sync-service',
                    resourceType: 'sync_job',
                    resourceId: jobId,
                    resourceLabel: jobId,
                    metadata: {
                        job_id: jobId,
                        processed: status.processed,
                        moved_active: movedActive,
                        moved_expired: movedExpired,
                        errors,
                        duration_ms: status.startTime ? (Date.now() - new Date(status.startTime).getTime()) : null,
                        moved_active_users: status.movedActiveUsers ?? [],
                        moved_expired_users: status.movedExpiredUsers ?? []
                    }
                },
                db
            );
        }

        await cleanupExpiredLogs(db);
    }
}