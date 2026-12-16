import { safeConsoleError, logInfo } from '../../utils/logger.js';
import { GraphService } from '../graph.service.js';
import { TokenService } from '../token.service.js';
import { type Redis } from 'ioredis';
import { db } from '@salvemundi/db';
import { cleanupExpiredLogs, logEvent } from '@salvemundi/logging';
import { AZURE_SYNC_FIELDS } from '@salvemundi/validations';
import {
    type SyncStatus, type SyncOptions, type SyncContext,
    SYNC_REDIS_KEY, SYNC_ABORT_KEY, GROUP_ACTIVE_LID, GROUP_EXPIRED_LID,
    PUBLIC_COMMITTEES_CACHE_TAG,
    getInitialStatus
} from './sync-types.js';
import { getSyncStatus, persistSyncStatus, revalidateFrontendCache, shouldExcludeUser } from './sync-helpers.js';
import { SyncProcessor } from './sync-processor.js';
import { SyncCache } from './sync-cache.js';
import { DbService } from '../db.service.js';

export class SyncJob {
    static async getStatus(redis: Redis): Promise<SyncStatus> {
        return await getSyncStatus(redis);
    }

    static async run(redis: Redis, options: SyncOptions = { fields: [] }) {
        const jobId = Math.random().toString(36).substring(2, 11);
        const resolvedOptions: SyncOptions = {
            ...options,
            fields: options.fields?.length ? options.fields : [...AZURE_SYNC_FIELDS]
        };

        const current = await getSyncStatus(redis);
        if (current.active && current.status === 'running') {
            const lastHeartbeat = current.lastHeartbeat ? new Date(current.lastHeartbeat).getTime() : 0;
            if (Date.now() - lastHeartbeat < 300000) return;
        }

        if (!resolvedOptions.silent) logInfo(`[sync-job.ts][run] [${jobId}] Starting BULK synchronization job...`);
        await redis.del(SYNC_ABORT_KEY);

        const status: SyncStatus = {
            ...getInitialStatus(),
            jobId,
            active: true,
            status: 'running',
            total: 0,
            startTime: new Date().toISOString(),
            lastHeartbeat: new Date().toISOString()
        };
        await redis.set(SYNC_REDIS_KEY, JSON.stringify(status), 'EX', 86400 * 7);

        try {
            const token = await TokenService.getAccessToken(redis);

            if (!resolvedOptions.silent) logInfo(`[sync-job.ts][run] [${jobId}] Step 1: Fetching users & group data...`);
            const [
                azureUsers,
                { committees, committeeCache, committeeByIdCache },
                { allLeden, userCacheByEntra, userCacheByEmail },
                { membershipCache },
                isUpnConversionEnabled
            ] = await Promise.all([
                GraphService.getAllUsers(),
                SyncCache.getCommittees(),
                SyncCache.getUsers(),
                SyncCache.getMemberships(),
                DbService.isFlagActive('auto_upn_conversion')
            ]);

            const [mainMembershipState, membershipMap] = await Promise.all([
                SyncCache.getMainMembershipState(),
                SyncCache.getAzureMembershipMap(
                    committees.filter((c): c is typeof c & { azure_group_id: string } => typeof c.azure_group_id === 'string').map(c => c.azure_group_id),
                    committeeCache
                )
            ]);

            status.total = azureUsers.length;
            status.lastHeartbeat = new Date().toISOString();

            const ctx: SyncContext & { membershipMap: Map<string, Map<number, boolean>> } = {
                redis,
                status,
                options: resolvedOptions,
                token,
                isUpnConversionEnabled,
                committeeCache,
                committeeByIdCache,
                ownerCache: new Map(),
                userCacheByEntra,
                userCacheByEmail,
                membershipCache,
                membershipMap,
                mainMembershipState
            };

            await redis.set(SYNC_REDIS_KEY, JSON.stringify(status), 'EX', 86400 * 7);

            let usersToProcess = azureUsers;
            if (resolvedOptions.activeOnly) {
                usersToProcess = azureUsers.filter(u => ctx.mainMembershipState.get(u.id)?.has(GROUP_ACTIVE_LID));
                status.excludedCount = azureUsers.length - usersToProcess.length;
                status.total = usersToProcess.length;
                await persistSyncStatus(redis, status);
            }

            const CHUNK_SIZE = 50;
            for (let i = 0; i < usersToProcess.length; i += CHUNK_SIZE) {
                if (await redis.get(SYNC_ABORT_KEY)) {
                    status.active = false;
                    status.status = 'aborted';
                    status.endTime = new Date().toISOString();
                    await Promise.all([persistSyncStatus(redis, status, false), redis.del(SYNC_ABORT_KEY)]);
                    return;
                }

                const chunk = usersToProcess.slice(i, i + CHUNK_SIZE);
                if (resolvedOptions.fields?.includes('profile_photo')) {
                    ctx.photoCache = await GraphService.getUserPhotosBatch(chunk.map(u => u.id));
                }

                await Promise.all(chunk.map(async (aUser) => {
                    const email = (aUser.mail || aUser.userPrincipalName || 'Unknown').toLowerCase();
                    if (shouldExcludeUser(email)) {
                        status.excludedCount++;
                        status.excludedUsers.push({ email });
                        status.processed++;
                    } else {
                        try {
                            await SyncProcessor.syncUserOptimized(ctx, aUser);
                            status.processed++;
                        } catch (error) {
                            status.errorCount++;
                            status.processed++;
                            status.errors.push({
                                email,
                                message: error instanceof Error ? error.message : String(error),
                                timestamp: new Date().toISOString()
                            });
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
                    status.warnings.push({
                        email: (dUser.email || 'Onbekend').toLowerCase(),
                        message: 'Niet gevonden in Azure AD.'
                    });
                }
            }

            status.active = false;
            status.status = 'completed';
            status.endTime = new Date().toISOString();
            await persistSyncStatus(redis, status);
            if (status.createdCount > 0 || status.successCount > 0) {
                await revalidateFrontendCache([PUBLIC_COMMITTEES_CACHE_TAG]);
            }
            await this.logSummary(jobId, status);
        } catch (error) {
            safeConsoleError(`[sync-job.ts][run] [${jobId}] Fatal error:`, error);
            const s = await getSyncStatus(redis);
            s.active = false;
            s.status = 'failed';
            s.endTime = new Date().toISOString();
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

    private static async isBulkSyncRunning(redis: Redis): Promise<boolean> {
        const current = await getSyncStatus(redis);
        if (!current.active || current.status !== 'running') return false;
        if (current.jobId?.startsWith('single-')) return false;
        const lastHeartbeat = current.lastHeartbeat ? new Date(current.lastHeartbeat).getTime() : 0;
        return Date.now() - lastHeartbeat < 300000;
    }

    private static async persistSingleSyncStatus(redis: Redis, status: SyncStatus): Promise<void> {
        if (await this.isBulkSyncRunning(redis)) return;
        await persistSyncStatus(redis, status, false);
    }

    static async syncByEntraId(redis: Redis, entraId: string, token: string, options: SyncOptions = { fields: [] }) {
        const resolvedOptions: SyncOptions = {
            ...options,
            fields: options.fields?.length ? options.fields : [...AZURE_SYNC_FIELDS]
        };

        const needsCommittees = Boolean(
            resolvedOptions.fields?.includes('committees') || resolvedOptions.convertUpn
        );
        const needsLifecycleGroups = Boolean(
            resolvedOptions.activeOnly ||
            resolvedOptions.fields?.includes('membership_status') ||
            resolvedOptions.fields?.includes('membership_expiry')
        );
        const needsUserGroups = needsCommittees || needsLifecycleGroups;

        let existingDbUser = await DbService.getUserByEntraId(entraId);
        let actualEntraId = entraId;

        if (!existingDbUser) {
            const byDirectusId = await DbService.getUserById(entraId);
            if (byDirectusId?.entra_id) {
                existingDbUser = byDirectusId;
                actualEntraId = byDirectusId.entra_id;
            }
        }

        const [aUser, committeeData, isUpnConversionEnabled] = await Promise.all([
            GraphService.getUser(actualEntraId),
            needsCommittees
                ? SyncCache.getCommittees()
                : Promise.resolve({
                    committees: [],
                    committeeCache: new Map<string, Awaited<ReturnType<typeof SyncCache.getCommittees>>['committees'][0]>(),
                    committeeByIdCache: new Map<number, Awaited<ReturnType<typeof SyncCache.getCommittees>>['committees'][0]>()
                }),
            resolvedOptions.convertUpn ? DbService.isFlagActive('auto_upn_conversion') : Promise.resolve(false)
        ]);

        const { committeeCache, committeeByIdCache } = committeeData;

        if (!aUser) {
            throw new Error(`Entra ID ${actualEntraId} niet gevonden in Azure AD.`);
        }

        const email = (aUser.mail || aUser.userPrincipalName || 'Onbekend').toLowerCase();

        if (!existingDbUser) {
            existingDbUser = await DbService.getUserByEntraId(aUser.id);
        }

        const userCacheByEntra = new Map<string, NonNullable<typeof existingDbUser>>();
        const userCacheByEmail = new Map<string, NonNullable<typeof existingDbUser>>();
        const membershipCache = new Map<string, Awaited<ReturnType<typeof DbService.getCommitteeMembers>>>();

        if (existingDbUser) {
            userCacheByEntra.set(aUser.id, existingDbUser);
            if (existingDbUser.email) {
                userCacheByEmail.set(existingDbUser.email.toLowerCase(), existingDbUser);
            }
            if (needsCommittees) {
                const userMemberships = await DbService.getCommitteeMembers(existingDbUser.id);
                membershipCache.set(existingDbUser.id, userMemberships);
            }
        } else if (resolvedOptions.forceLink) {
            const unlinkedUser = await DbService.getUserByEmail(email);
            if (unlinkedUser) {
                userCacheByEmail.set(email, unlinkedUser);
                if (needsCommittees) {
                    const userMemberships = await DbService.getCommitteeMembers(unlinkedUser.id);
                    membershipCache.set(unlinkedUser.id, userMemberships);
                }
            }
        }

        const mainGroupsSet = new Set<string>();
        const userMap = new Map<number, boolean>();

        if (needsUserGroups) {
            const [userGroups, ownedGroups] = await Promise.all([
                GraphService.getUserGroups(aUser.id),
                needsCommittees ? GraphService.getUserOwnedGroups(aUser.id) : Promise.resolve([])
            ]);

            const ownedGroupIds = new Set(ownedGroups.map(g => g.id));
            const matchingCommitteeGroups: { groupId: string; committeeId: number }[] = [];

            for (const group of userGroups) {
                if (group.id === GROUP_ACTIVE_LID || group.id === GROUP_EXPIRED_LID) {
                    mainGroupsSet.add(group.id);
                }
                if (needsCommittees) {
                    const dComm = committeeCache.get(group.id);
                    if (dComm && typeof dComm.id === 'number') {
                        if (ownedGroupIds.has(group.id)) {
                            userMap.set(dComm.id, true);
                        } else {
                            matchingCommitteeGroups.push({ groupId: group.id, committeeId: dComm.id });
                        }
                    }
                }
            }

            if (needsCommittees) {
                for (const group of ownedGroups) {
                    const dComm = committeeCache.get(group.id);
                    if (dComm && typeof dComm.id === 'number') {
                        userMap.set(dComm.id, true);
                    }
                }

                await Promise.all(
                    matchingCommitteeGroups.map(async ({ groupId, committeeId }) => {
                        const owners = await GraphService.getGroupOwners(groupId);
                        userMap.set(committeeId, owners.includes(aUser.id));
                    })
                );
            }
        }

        const membershipMap = new Map([[aUser.id, userMap]]);
        const mainMembershipState = new Map([[aUser.id, mainGroupsSet]]);

        const status: SyncStatus = {
            ...getInitialStatus(),
            active: true,
            status: 'running',
            total: 1,
            jobId: `single-${aUser.id}`,
            startTime: new Date().toISOString()
        };

        const ctx: SyncContext & { membershipMap: Map<string, Map<number, boolean>> } = {
            redis,
            status,
            options: resolvedOptions,
            token,
            isUpnConversionEnabled,
            committeeCache,
            committeeByIdCache,
            ownerCache: new Map(),
            userCacheByEntra,
            userCacheByEmail,
            membershipCache,
            membershipMap,
            mainMembershipState
        };

        if (resolvedOptions.activeOnly && !mainMembershipState.get(aUser.id)?.has(GROUP_ACTIVE_LID)) {
            status.active = false;
            status.status = 'completed';
            status.excludedCount = 1;
            status.excludedUsers.push({ email });
            status.processed = 1;
            status.endTime = new Date().toISOString();
            await this.persistSingleSyncStatus(redis, status);
            return;
        }

        try {
            await SyncProcessor.syncUserOptimized(ctx, aUser);
            status.processed = 1;
            status.active = false;
            status.status = 'completed';
            status.endTime = new Date().toISOString();
            await this.persistSingleSyncStatus(redis, status);
            if (status.createdCount > 0 || status.successCount > 0) {
                await revalidateFrontendCache([PUBLIC_COMMITTEES_CACHE_TAG]);
            }
        } catch (error) {
            status.active = false;
            status.status = 'failed';
            status.endTime = new Date().toISOString();
            status.errorCount = 1;
            status.processed = 1;
            status.errors.push({
                email,
                message: error instanceof Error ? error.message : String(error),
                timestamp: new Date().toISOString()
            });
            await this.persistSingleSyncStatus(redis, status);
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

        await cleanupExpiredLogs(db);
    }
}
