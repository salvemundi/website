import { db } from '../../plugins/db.js';
import { schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { type AzureUser } from '../graph.service.js';
import { type SyncContext, GROUP_ACTIVE_LID, GROUP_EXPIRED_LID } from './sync-types.js';
import { ManagementService } from '../management.service.js';
import { safeConsoleError } from '../../utils/logger.js';
import { ExpiryCheckJob } from '../expiry-check.job.js';
import { DbService } from '../db.service.js';

export interface DirectusUserRecord {
    id: string | number;
    membership_expiry?: string | null;
    membership_status?: string | null;
}

function formatMembershipStatus(status: string): string {
    switch (status) {
        case 'active':
            return 'Actief';
        case 'expired':
            return 'Verlopen';
        case 'none':
            return 'Geen';
        default:
            return status;
    }
}

export class SyncLifecycle {
    static async handleLifecycle(
        ctx: SyncContext,
        aUser: AzureUser,
        dUser: DirectusUserRecord,
        currentExpiry?: string | null
    ): Promise<{ field: string; old: unknown; new: unknown }[]> {
        const changes: { field: string; old: unknown; new: unknown }[] = [];
        const lockerKey = `lock:sync:user:${aUser.id}`;
        const hasLock = await ctx.redis.set(lockerKey, 'locked', 'EX', 30, 'NX');

        if (!hasLock) {
            safeConsoleError(`[sync-lifecycle.ts][handleLifecycle] Skip lifecycle for ${(aUser.mail || aUser.userPrincipalName)} - already being processed.`);
            return [];
        }

        try {
            const expiryDate = currentExpiry ? new Date(currentExpiry) : (dUser.membership_expiry ? new Date(dUser.membership_expiry) : null);
            if (expiryDate) {
                expiryDate.setHours(0, 0, 0, 0);
            }
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const isActive = expiryDate !== null && expiryDate >= today;
            const currentStatus = dUser.membership_status || 'none';
            const desiredStatus = isActive ? 'active' : 'expired';

            const daysSinceExpiry = expiryDate
                ? Math.round((today.getTime() - expiryDate.getTime()) / (1000 * 60 * 60 * 24))
                : Infinity;
            const ignoreGrace = ctx.options.ignoreGracePeriod ?? false;
            const shouldBeInActiveGroup = isActive || (!ignoreGrace && expiryDate !== null && daysSinceExpiry < 14);

            const userGroups = ctx.mainMembershipState.get(aUser.id) || new Set<string>();
            const userInActiveGroup = userGroups.has(GROUP_ACTIVE_LID);
            const userInExpiredGroup = userGroups.has(GROUP_EXPIRED_LID);

            if (currentStatus !== desiredStatus) {
                const shouldSyncAccountStatus = !ctx.options.fields?.length || ctx.options.fields.includes('status');
                await db
                    .update(schema.directus_users)
                    .set(
                        shouldSyncAccountStatus
                            ? { membership_status: desiredStatus, status: 'active' }
                            : { membership_status: desiredStatus }
                    )
                    .where(eq(schema.directus_users.id, String(dUser.id)));
                changes.push({
                    field: 'Lidmaatschapsstatus',
                    old: formatMembershipStatus(currentStatus),
                    new: formatMembershipStatus(desiredStatus)
                });
                const userEntry = {
                    email: (aUser.mail || aUser.userPrincipalName || 'onbekend').toLowerCase(),
                    name: aUser.displayName || undefined,
                };
                if (desiredStatus === 'active') {
                    ctx.status.movedActiveCount++;
                    ctx.status.movedActiveUsers.push(userEntry);
                } else {
                    ctx.status.movedExpiredCount++;
                    ctx.status.movedExpiredUsers.push(userEntry);
                }
            }

            if (ctx.options.sendExpiryEmails && desiredStatus === 'expired' && expiryDate && daysSinceExpiry >= 0 && daysSinceExpiry <= 14) {
                try {
                    const fullUser = await DbService.getUserById(String(dUser.id));
                    if (fullUser) {
                        await ExpiryCheckJob.notifyMember(ctx.redis, fullUser, 'expired');
                    }
                } catch (error) {
                    safeConsoleError('[sync-lifecycle.ts][handleLifecycle] Failed to trigger expired email notification:', error);
                }
            }

            const beforeGroups = [
                ...(userInActiveGroup ? ['Leden_Actief'] : []),
                ...(userInExpiredGroup ? ['Leden_Verlopen'] : [])
            ];

            let groupChanged = false;

            if (shouldBeInActiveGroup) {
                if (!userInActiveGroup) {
                    await ManagementService.addGroupMember(GROUP_ACTIVE_LID, aUser.id);
                    userGroups.add(GROUP_ACTIVE_LID);
                    ctx.mainMembershipState.set(aUser.id, userGroups);
                    groupChanged = true;
                }
                if (userInExpiredGroup) {
                    await ManagementService.removeGroupMember(GROUP_EXPIRED_LID, aUser.id);
                    userGroups.delete(GROUP_EXPIRED_LID);
                    ctx.mainMembershipState.set(aUser.id, userGroups);
                    groupChanged = true;
                }
            } else {
                if (userInActiveGroup) {
                    await ManagementService.removeGroupMember(GROUP_ACTIVE_LID, aUser.id);
                    userGroups.delete(GROUP_ACTIVE_LID);
                    ctx.mainMembershipState.set(aUser.id, userGroups);
                    groupChanged = true;
                }
                if (!userInExpiredGroup) {
                    await ManagementService.addGroupMember(GROUP_EXPIRED_LID, aUser.id);
                    userGroups.add(GROUP_EXPIRED_LID);
                    ctx.mainMembershipState.set(aUser.id, userGroups);
                    groupChanged = true;
                }
            }

            if (groupChanged) {
                changes.push({
                    field: 'Azure-lidmaatschapsgroep',
                    old: beforeGroups.length > 0 ? beforeGroups.join(' & ') : 'Geen',
                    new: shouldBeInActiveGroup ? 'Leden_Actief' : 'Leden_Verlopen'
                });
            }
        } finally {
            await ctx.redis.del(lockerKey);
        }
        return changes;
    }
}
