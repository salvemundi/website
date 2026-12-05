'use server';

import { safeConsoleError } from '@/server/utils/logger';
import { getRedis } from '@/server/auth/redis-client';
import { checkSyncAccess, AZURE_SYNC_URL, INTERNAL_TOKEN } from '@/server/actions/infrastructure/azure-sync/sync-access';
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

export async function getSyncStatusAction(): Promise<GetSyncStatusResult> {
    const actor = await checkSyncAccess();
    if (!actor) return { success: false, error: 'Geen toegang.' };

    try {
        const redis = await getRedis();
        const statusRaw = await redis.get('v7:sync:status');
        if (!statusRaw) {
            return { success: true, status: EMPTY_SYNC_STATUS };
        }
        const parsed = JSON.parse(statusRaw) as Partial<SyncStatus>;
        return { success: true, status: normalizeSyncStatus(parsed) };
    } catch (error: unknown) {
        safeConsoleError('[sync-monitoring.actions.ts][getSyncStatusAction]', error);
        return { success: false, error: 'Kon sync-status niet ophalen.' };
    }
}

export async function stopSyncAction(): Promise<SyncActionResult> {
    const actor = await checkSyncAccess();
    if (!actor) return { success: false, error: 'Geen toegang.' };

    try {
        const redis = await getRedis();
        await redis.set('v7:sync:abort', 'true', 'EX', 3600);

        const statusRaw = await redis.get('v7:sync:status');
        if (statusRaw) {
            const status = JSON.parse(statusRaw) as Partial<SyncStatus>;
            if (status.active) {
                status.abortRequested = true;
                await redis.set('v7:sync:status', JSON.stringify(status), 'EX', 86400 * 7);
            }
        }
        return { success: true };
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Onbekende fout';
        safeConsoleError('[sync-monitoring.actions.ts][stopSyncAction] Stop sync failed:', message);
        return { success: false, error: message };
    }
}

export async function resetSyncStatusAction(): Promise<SyncActionResult> {
    const actor = await checkSyncAccess();
    if (!actor) return { success: false, error: 'Geen toegang.' };

    if (!INTERNAL_TOKEN) {
        return { success: false, error: 'Systeemfout: Ontbrekende service token.' };
    }

    if (!AZURE_SYNC_URL) {
        return { success: false, error: 'Sync service URL niet geconfigureerd.' };
    }

    try {
        const res = await fetch(`${AZURE_SYNC_URL}/api/sync/reset`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${INTERNAL_TOKEN}`
            }
        });

        if (!res.ok) return { success: false, error: 'Reset mislukt.' };

        return { success: true };
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Onbekende fout';
        safeConsoleError('[sync-monitoring.actions.ts][resetSyncStatusAction] Reset sync failed:', message);
        return { success: false, error: message };
    }
}
