'use server';

import { z } from 'zod';
import { safeConsoleError, logWarn } from '@/server/utils/logger';
import { revalidateTag, revalidatePath } from 'next/cache';
import { azureSyncRunSchema, type AzureSyncRunOptions } from '@salvemundi/validations';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { checkSyncAccess, AZURE_SYNC_URL, INTERNAL_TOKEN } from '@/server/actions/infrastructure/azure-sync/sync-access';
import { revalidatePublicCommitteesCache } from '@/server/queries/commissies/public-committees.cache';
import { DEFAULT_SYNC_FIELDS, type SyncActionResult } from '@/shared/types/sync';

interface SyncServiceErrorResponse {
    details?: unknown;
    error?: unknown;
}

const entraIdSchema = z.string().trim().uuid();

const executeTriggerFullSync = withBeheerAction<
    AzureSyncRunOptions | undefined,
    z.infer<typeof azureSyncRunSchema>,
    SyncActionResult
>({
    actionName: 'sync-tasks.triggerFullSyncAction',
    feature: 'sync',
    schema: azureSyncRunSchema,
    mapInput: (options) => options ?? { fields: DEFAULT_SYNC_FIELDS },
    validationErrorMessage: 'Ongeldige synchronisatie-instellingen.',
    fallbackErrorMessage: 'Kon geen verbinding maken met de sync service.',
    audit: { action: 'sync.job.triggered' },
    handler: async (parsedOptions, ctx) => {
        if (!INTERNAL_TOKEN) {
            return { success: false, error: 'Systeemfout: Ontbrekende service token.' };
        }

        if (!AZURE_SYNC_URL) {
            safeConsoleError('[sync-tasks.actions.ts][triggerFullSyncAction] AZURE_SYNC_SERVICE_URL is not configured.');
            return { success: false, error: 'Systeemfout: Sync service URL niet geconfigureerd.' };
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        try {
            const res = await fetch(`${AZURE_SYNC_URL}/api/sync/run`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${INTERNAL_TOKEN}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(parsedOptions),
                signal: controller.signal,
            });
            clearTimeout(timeoutId);

            if (!res.ok) {
                const errorData = (await res.json().catch((parseError: unknown) => {
                    safeConsoleError('[sync-tasks.actions.ts][triggerFullSyncAction] Error parsing sync response:', parseError);
                    return { error: 'Sync service onbeschikbaar' };
                })) as SyncServiceErrorResponse;

                safeConsoleError(`[sync-tasks.actions.ts][triggerFullSyncAction] POST /run failed with status ${res.status}`, errorData);

                const errorMsg = typeof errorData.details === 'string'
                    ? errorData.details
                    : typeof errorData.error === 'string'
                        ? errorData.error
                        : 'Sync service onbeschikbaar';

                return {
                    success: false,
                    error: `Startfout: ${errorMsg}`,
                };
            }

            ctx.setAudit({
                resource: { type: 'sync_job', id: 'azure_sync_full', label: 'Volledige Azure Sync' },
                metadata: {
                    fields: parsedOptions.fields ?? DEFAULT_SYNC_FIELDS,
                    convert_upn: Boolean(parsedOptions.convertUpn),
                },
            });

            return { success: true, message: 'Synchronisatie gestart.' };
        } catch (error: unknown) {
            clearTimeout(timeoutId);
            if (error instanceof Error && error.name === 'AbortError') {
                return { success: false, error: 'Kon de synchronisatie niet starten (timeout na 30s).' };
            }
            safeConsoleError(`[sync-tasks.actions.ts][triggerFullSyncAction] Connection error to ${AZURE_SYNC_URL}/api/sync/run`, error);
            return { success: false, error: 'Kon geen verbinding maken met de sync service.' };
        }
    },
});

export async function triggerFullSyncAction(options?: AzureSyncRunOptions): Promise<SyncActionResult> {
    return executeTriggerFullSync(options);
}

export async function triggerUserSyncAction(entraId: string, options?: AzureSyncRunOptions): Promise<SyncActionResult> {
    const parsedId = entraIdSchema.safeParse(entraId);
    if (!parsedId.success) {
        return { success: false, error: 'Ongeldige Entra ID. Voer een geldige UUID in.' };
    }

    const cleanEntraId = parsedId.data;
    const actor = await checkSyncAccess(cleanEntraId);
    if (!actor) return { success: false, error: 'Geen toegang.' };

    if (!INTERNAL_TOKEN) {
        return { success: false, error: 'Systeemfout: Ontbrekende service token.' };
    }

    if (!AZURE_SYNC_URL) {
        safeConsoleError('[sync-tasks.actions.ts][triggerUserSyncAction] AZURE_SYNC_SERVICE_URL is not configured.');
        return { success: false, error: 'Systeemfout: Sync service URL niet geconfigureerd.' };
    }

    const payloadOptions = options ?? { fields: DEFAULT_SYNC_FIELDS, convertUpn: true };
    const parsedOptions = azureSyncRunSchema.safeParse(payloadOptions);
    if (!parsedOptions.success) {
        return { success: false, error: 'Ongeldige synchronisatie-instellingen.' };
    }

    let targetUser: { id: string; entra_id: string | null; email: string | null } | undefined;
    try {
        const { db, schema } = await import('@salvemundi/db');
        const { eq } = await import('drizzle-orm');
        targetUser = await db.query.directus_users.findFirst({
            where: eq(schema.directus_users.entra_id, cleanEntraId),
            columns: { id: true, entra_id: true, email: true }
        });
    } catch (error: unknown) {
        safeConsoleError(`[sync-tasks.actions.ts][triggerUserSyncAction] Drizzle lookup failed for Entra ID ${cleanEntraId}`, error);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    try {
        const res = await fetch(`${AZURE_SYNC_URL}/api/sync/run/${encodeURIComponent(cleanEntraId)}`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${INTERNAL_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(parsedOptions.data),
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (!res.ok) {
            const errorData = (await res.json().catch((parseError: unknown) => {
                safeConsoleError('[sync-tasks.actions.ts][triggerUserSyncAction] Error parsing sync response:', parseError);
                return { error: 'Sync service onbeschikbaar' };
            })) as SyncServiceErrorResponse;

            safeConsoleError(`[sync-tasks.actions.ts][triggerUserSyncAction] POST /run/:id failed with status ${res.status}`, errorData);

            const errorMsg = typeof errorData.details === 'string'
                ? errorData.details
                : typeof errorData.error === 'string'
                    ? errorData.error
                    : 'Onbekende fout';

            return {
                success: false,
                error: `Servicefout: ${errorMsg}`
            };
        }

        const userEmailStr = typeof targetUser?.email === 'string' ? targetUser.email : undefined;
        const emailSlug = userEmailStr?.split('@')[0]?.replace(/\./g, '-');
        if (emailSlug) revalidatePath(`/beheer/leden/${encodeURIComponent(emailSlug)}`);
        revalidateTag(`user_${cleanEntraId}`, 'max');
        revalidatePath('/beheer/commissies');
        revalidatePublicCommitteesCache();

        const isSelf = actor.entra_id === cleanEntraId || (targetUser !== undefined && actor.id === targetUser.id);
        if (isSelf) {
            const { clearSessionCache } = await import('@/server/auth/session-utils');
            await clearSessionCache();
            revalidatePath('/profiel');
        }

        return { success: true, message: `Gebruiker ${cleanEntraId} gesynchroniseerd.` };
    } catch (error: unknown) {
        clearTimeout(timeoutId);
        if (error instanceof Error && error.name === 'AbortError') {
            logWarn(`[sync-tasks.actions.ts][triggerUserSyncAction] Request to ${AZURE_SYNC_URL} timed out after 60s`);
            return {
                success: false,
                error: 'De synchronisatie duurt te lang (60s). De taak loopt mogelijk nog op de achtergrond; ververs de pagina over een minuut.'
            };
        }
        safeConsoleError(`[sync-tasks.actions.ts][triggerUserSyncAction] Connection error to ${AZURE_SYNC_URL}/api/sync/run/${cleanEntraId}`, error);
        return { success: false, error: 'Kon geen verbinding maken met de sync service.' };
    }
}
