'use server';

import { getRedis } from '@/server/auth/redis-client';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { AZURE_SYNC_URL, INTERNAL_TOKEN } from '@/server/actions/infrastructure/azure-sync/sync-access';
import {
    EMPTY_SYNC_STATUS,
    type GetSyncStatusResult,
    type SyncActionResult,
    type SyncStatus,
} from '@/shared/types/sync';

function normalizeSyncStatus(raw: Partial<SyncStatus>): SyncStatus {
    return {
        ...EMPTY_SYNC_STATUS,
        ...raw,
        errors: Array.isArray(raw.errors) ? raw.errors : [],
        warnings: Array.isArray(raw.warnings) ? raw.warnings : [],
        missingData: Array.isArray(raw.missingData) ? raw.missingData : [],
        successfulUsers: Array.isArray(raw.successfulUsers) ? raw.successfulUsers : [],
        excludedUsers: Array.isArray(raw.excludedUsers) ? raw.excludedUsers : [],
        createdUsers: Array.isArray(raw.createdUsers) ? raw.createdUsers : [],
        movedActiveUsers: Array.isArray(raw.movedActiveUsers) ? raw.movedActiveUsers : [],
        movedExpiredUsers: Array.isArray(raw.movedExpiredUsers) ? raw.movedExpiredUsers : [],
    };
}

const executeGetSyncStatus = withBeheerAction<void, void, GetSyncStatusResult>({
    actionName: 'sync-monitoring.getSyncStatusAction',
    feature: 'sync',
    fallbackErrorMessage: 'Kon sync-status niet ophalen.',
    audit: false,
    handler: async () => {
        const redis = await getRedis();
        const statusRaw = await redis.get('v7:sync:status');
        if (!statusRaw) {
            return { success: true, status: EMPTY_SYNC_STATUS };
        }
        const parsed = JSON.parse(statusRaw) as Partial<SyncStatus>;
        return { success: true, status: normalizeSyncStatus(parsed) };
    },
});

export async function getSyncStatusAction(): Promise<GetSyncStatusResult> {
    return executeGetSyncStatus(undefined);
}

const executeStopSync = withBeheerAction<void, void, SyncActionResult>({
    actionName: 'sync-monitoring.stopSyncAction',
    feature: 'sync',
    fallbackErrorMessage: 'Stoppen van synchronisatie mislukt.',
    audit: { action: 'sync.job.stopped' },
    handler: async (_input, ctx) => {
        const redis = await getRedis();
        await redis.set('v7:sync:abort', 'true', 'EX', 3600);

        let wasActive = false;
        const statusRaw = await redis.get('v7:sync:status');
        if (statusRaw) {
            const status = JSON.parse(statusRaw) as Partial<SyncStatus>;
            if (status.active) {
                wasActive = true;
                status.abortRequested = true;
                await redis.set('v7:sync:status', JSON.stringify(status), 'EX', 86400 * 7);
            }
        }

        ctx.setAudit({
            resource: { type: 'sync_job', id: 'azure_sync', label: 'Azure Sync' },
            before: { active: wasActive, abort_requested: false },
            after: { abort_requested: true },
        });

        return { success: true };
    },
});

export async function stopSyncAction(): Promise<SyncActionResult> {
    return executeStopSync(undefined);
}

const executeResetSyncStatus = withBeheerAction<void, void, SyncActionResult>({
    actionName: 'sync-monitoring.resetSyncStatusAction',
    feature: 'sync',
    fallbackErrorMessage: 'Reset mislukt.',
    audit: { action: 'sync.job.reset' },
    handler: async (_input, ctx) => {
        if (!INTERNAL_TOKEN) {
            return { success: false, error: 'Systeemfout: Ontbrekende service token.' };
        }

        if (!AZURE_SYNC_URL) {
            return { success: false, error: 'Sync service URL niet geconfigureerd.' };
        }

        const res = await fetch(`${AZURE_SYNC_URL}/api/sync/reset`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${INTERNAL_TOKEN}`,
            },
        });

        if (!res.ok) return { success: false, error: 'Reset mislukt.' };

        ctx.setAudit({
            resource: { type: 'sync_job', id: 'azure_sync', label: 'Azure Sync' },
            after: { status: 'reset' },
        });

        return { success: true };
    },
});

export async function resetSyncStatusAction(): Promise<SyncActionResult> {
    return executeResetSyncStatus(undefined);
}
