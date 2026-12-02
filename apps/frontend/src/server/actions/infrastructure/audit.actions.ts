'use server';

import { revalidatePath, revalidateTag, unstable_noStore as noStore } from 'next/cache';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import {
    AuditSettingsSchema,
    LogDomainSchema,
    LogFilterSchema,
    LogSeveritySchema,
    ResolveAlertSchema,
    ResolveAllOpenAlertsSchema,
    type AlertGroup,
    type AuditSettings,
    type LogDomain,
    type LogFilterInput,
    type LoggingStats,
    type LogSeverity,
    type PendingSignup,
    type ResolveAlertInput,
    type ResolveAllOpenAlertsInput,
    type SystemLog,
} from '@salvemundi/validations';
import { canAccess } from '@/shared/lib/permissions';
import { isAccEnvironment } from '@/lib/config/feature-flags';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { logFrontendAdminAction } from '@/server/utils/audit-logger';
import { logWarn, safeConsoleError } from '@/server/utils/logger';
import {
    acknowledgeAlertsInternal,
    getAlertGroupsInternal,
    getCorrelatedLogsInternal,
    getGroupedAlertsInternal,
    getLogCorrelationsInternal,
    getLoggingOverviewInternal,
    getPendingSignupsInternal,
    getStructuredLogsInternal,
    getSystemLogByIdInternal,
    resolveAlertsInternal,
    resolveAllOpenAlertsInternal,
    type OverviewRange,
} from '@/server/queries/audit/audit.queries';

type ActionResponse<T> = { success: true; data: T } | { success: false; error: string };

interface QueueStatusData {
    queues: {
        new_users: {
            count: number;
            samples: { retries: number; maxRetries: number; userId?: string | null; email?: string | null }[];
        };
        sync_existing: {
            count: number;
            samples: { retries: number; maxRetries: number; userId?: string | null; email?: string | null }[];
        };
    };
    timestamp: string;
    uptime: number;
}

async function checkAuditAccess() {
    const session = await getEnrichedSession();
    if (!session) return null;

    const user = session.user;
    if (!canAccess(user.committees, 'logging')) return null;
    return session;
}

function actorLabelOf(session: NonNullable<Awaited<ReturnType<typeof checkAuditAccess>>>): string {
    const user = session.user;
    return `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || user.email;
}

export async function getLoggingOverviewAction(
    range: OverviewRange = '7d'
): Promise<ActionResponse<LoggingStats>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    try {
        const stats = await getLoggingOverviewInternal(range);
        return { success: true, data: stats };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getLoggingOverviewAction] Failed to fetch overview:', error);
        return { success: false, error: 'Kon statistieken niet ophalen.' };
    }
}

export async function getLoggingStatsAction(): Promise<ActionResponse<LoggingStats>> {
    return getLoggingOverviewAction('14d');
}

const GroupedAlertFilterSchema = z.object({
    includeResolved: z.boolean().optional(),
    domain: LogDomainSchema.optional(),
    severity: LogSeveritySchema.optional(),
    search: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
});

export async function getGroupedAlertsAction(options: {
    includeResolved?: boolean;
    domain?: LogDomain;
    severity?: LogSeverity;
    search?: string;
    limit?: number;
} = {}): Promise<ActionResponse<AlertGroup[]>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const parsed = GroupedAlertFilterSchema.safeParse(options);
    if (!parsed.success) return { success: false, error: 'Ongeldige filter.' };

    try {
        const groups = await getGroupedAlertsInternal(parsed.data);
        return { success: true, data: groups };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getGroupedAlertsAction] Failed to fetch grouped alerts:', error);
        return { success: false, error: 'Kon meldingen niet ophalen.' };
    }
}

export async function getAlertGroupsAction(options: {
    includeResolved?: boolean;
    domain?: LogDomain;
    severity?: LogSeverity;
    search?: string;
    limit?: number;
} = {}): Promise<ActionResponse<{ groups: AlertGroup[]; openCount: number }>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const parsed = GroupedAlertFilterSchema.safeParse(options);
    if (!parsed.success) return { success: false, error: 'Ongeldige filter.' };

    try {
        return { success: true, data: await getAlertGroupsInternal(parsed.data) };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getAlertGroupsAction] Failed to fetch alerts:', error);
        return { success: false, error: 'Kon meldingen niet ophalen.' };
    }
}

export async function getStructuredLogsAction(
    filters: LogFilterInput = {}
): Promise<ActionResponse<{ logs: SystemLog[]; totalCount: number; hasMore: boolean }>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const parsed = LogFilterSchema.safeParse(filters);
    if (!parsed.success) return { success: false, error: 'Ongeldige filter.' };

    try {
        return { success: true, data: await getStructuredLogsInternal(parsed.data) };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getStructuredLogsAction] Failed to fetch logs:', error);
        return { success: false, error: 'Kon logs niet ophalen.' };
    }
}

export async function getFilteredLogsAction(
    input: LogFilterInput
): Promise<ActionResponse<{ logs: SystemLog[]; totalCount: number }>> {
    return getStructuredLogsAction(input);
}

export async function getLogCorrelationsAction(
    id: string,
    fingerprint?: string | null
): Promise<ActionResponse<SystemLog[]>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };
    if (!id && !fingerprint) return { success: true, data: [] };

    try {
        return { success: true, data: await getLogCorrelationsInternal(id, fingerprint) };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getLogCorrelationsAction] Failed to fetch correlations:', error);
        return { success: false, error: 'Kon gerelateerde meldingen niet ophalen.' };
    }
}

export async function getCorrelatedLogsAction(fingerprint: string): Promise<ActionResponse<SystemLog[]>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };
    if (!fingerprint) return { success: true, data: [] };

    try {
        return { success: true, data: await getCorrelatedLogsInternal(fingerprint) };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getCorrelatedLogsAction] Failed to fetch correlated logs:', error);
        return { success: false, error: 'Kon gerelateerde meldingen niet ophalen.' };
    }
}

export async function getLogByIdAction(logId: string): Promise<ActionResponse<SystemLog | null>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    try {
        return { success: true, data: await getSystemLogByIdInternal(logId) };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getLogByIdAction] Failed to fetch log:', error);
        return { success: false, error: 'Kon logregel niet ophalen.' };
    }
}

export async function acknowledgeAlertAction(input: {
    logId?: string;
    logIds?: string[];
    fingerprint?: string;
    fingerprints?: string[];
}): Promise<ActionResponse<{ updated: number; updatedCount: number }>> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };
    const hasTarget =
        Boolean(input.logId) ||
        Boolean(input.fingerprint) ||
        (input.logIds !== undefined && input.logIds.length > 0) ||
        (input.fingerprints !== undefined && input.fingerprints.length > 0);
    if (!hasTarget) return { success: false, error: 'Geen melding opgegeven.' };

    try {
        const updated = await acknowledgeAlertsInternal(input);
        revalidatePath('/beheer/logging');
        revalidatePath('/beheer');
        return { success: true, data: { updated, updatedCount: updated } };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][acknowledgeAlertAction] Failed to acknowledge alert:', error);
        return { success: false, error: 'Markeren als gezien mislukt.' };
    }
}

export async function resolveAlertAction(
    input: ResolveAlertInput
): Promise<ActionResponse<{ updated: number; updatedCount: number }>> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const parsed = ResolveAlertSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: 'Ongeldige invoer.' };

    try {
        const updated = await resolveAlertsInternal({
            logId: parsed.data.logId,
            logIds: parsed.data.logIds,
            fingerprint: parsed.data.fingerprint,
            fingerprints: parsed.data.fingerprints,
            resolvedBy: actorLabelOf(admin),
            resolutionNote: parsed.data.resolution_note ?? null,
        });
        revalidatePath('/beheer/logging');
        revalidatePath('/beheer');
        return { success: true, data: { updated, updatedCount: updated } };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][resolveAlertAction] Failed to resolve alert:', error);
        return { success: false, error: 'Oplossen van melding mislukt.' };
    }
}

export async function resolveAllOpenAlertsAction(
    input: ResolveAllOpenAlertsInput = {}
): Promise<ActionResponse<{ updated: number; updatedCount: number }>> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const parsed = ResolveAllOpenAlertsSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: 'Ongeldige invoer.' };

    try {
        const updated = await resolveAllOpenAlertsInternal({
            domain: parsed.data.domain,
            severity: parsed.data.severity,
            search: parsed.data.search,
            resolvedBy: actorLabelOf(admin),
            resolutionNote: parsed.data.resolution_note ?? null,
        });
        revalidatePath('/beheer/logging');
        revalidatePath('/beheer');
        return { success: true, data: { updated, updatedCount: updated } };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][resolveAllOpenAlertsAction] Failed to resolve all open alerts:', error);
        return { success: false, error: 'Oplossen van openstaande meldingen mislukt.' };
    }
}

export async function getPendingSignupsAction(): Promise<ActionResponse<PendingSignup[]>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    try {
        const aggregated = await getPendingSignupsInternal();
        return { success: true, data: aggregated };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getPendingSignupsAction] Failed to fetch pending signups:', error);
        return { success: false, error: 'Kon inschrijvingen niet ophalen.' };
    }
}

export async function approveSignupAction(
    id: string,
    type: string
): Promise<{ success: boolean; error?: string }> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    try {
        const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
        const res = await fetch(`${process.env.FINANCE_SERVICE_URL}/api/finance/approve`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${internalToken}`,
            },
            body: JSON.stringify({ mollieId: id }),
        });

        if (!res.ok) {
            let errorMsg = 'Goedkeuren mislukt.';
            try {
                const responseData = (await res.json()) as { message?: string };
                if (responseData.message) {
                    errorMsg = responseData.message;
                }
            } catch {
                // Keep default message
            }
            return { success: false, error: errorMsg };
        }

        let userName = 'Onbekend';
        let email = '';
        const tx = await db.query.transactions.findFirst({
            columns: { user_id: true, email: true, first_name: true, last_name: true },
            where: eq(schema.transactions.mollie_id, id),
        });

        if (tx) {
            email = tx.email || '';
            if (tx.first_name || tx.last_name) {
                userName = `${tx.first_name || ''} ${tx.last_name || ''}`.trim();
            }
        }

        if (type === 'membership_renewal' && tx?.user_id) {
            const { renewMembershipAction } = await import('@/server/actions/beheer/leden/beheer-leden-membership.actions');
            await renewMembershipAction(tx.user_id, 12);
        }

        await db.update(schema.transactions)
            .set({ approval_status: 'approved' })
            .where(eq(schema.transactions.mollie_id, id));

        await logFrontendAdminAction({
            action: 'leden.signup.approved',
            resource: {
                type: 'transaction',
                id,
                label: userName !== 'Onbekend' ? userName : id,
            },
            before: { approval_status: 'pending' },
            after: { approval_status: 'approved' },
            metadata: {
                type,
                lid_naam: userName,
                lid_email: email,
                ...(type === 'membership_renewal' ? { duur: '12 maanden' } : {}),
            },
        });

        revalidatePath('/beheer/logging');
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError(`[audit.actions.ts][approveSignupAction] Failed to approve signup ${id}:`, error);
        return { success: false, error: 'Goedkeuren mislukt.' };
    }
}

export async function rejectSignupAction(
    id: string,
    type: string
): Promise<{ success: boolean; error?: string }> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    try {
        await db.update(schema.transactions)
            .set({ approval_status: 'rejected' })
            .where(eq(schema.transactions.mollie_id, id));

        await logFrontendAdminAction({
            action: 'leden.signup.rejected',
            resource: { type: 'transaction', id, label: id },
            before: { approval_status: 'pending' },
            after: { approval_status: 'rejected' },
            metadata: { type },
        });

        revalidatePath('/beheer/logging');
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError(`[audit.actions.ts][rejectSignupAction] Failed to reject signup ${id}:`, error);
        return { success: false, error: 'Afwijzen mislukt.' };
    }
}

export async function getAuditSettingsAction(): Promise<ActionResponse<{ manual_approval: boolean }>> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    if (isAccEnvironment()) {
        return { success: true, data: { manual_approval: true } };
    }

    try {
        const rows = await db.select({
            is_active: schema.feature_flags.is_active,
        }).from(schema.feature_flags)
            .where(eq(schema.feature_flags.name, 'manual_approval'))
            .limit(1);
        return { success: true, data: { manual_approval: rows.length > 0 ? !!rows[0].is_active : false } };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getAuditSettingsAction] Failed to fetch audit settings:', error);
        return { success: true, data: { manual_approval: false } };
    }
}

export async function updateAuditSettingsAction(
    input: boolean | AuditSettings
): Promise<{ success: boolean; error?: string }> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    let manualApproval: boolean;
    if (typeof input === 'boolean') {
        manualApproval = input;
    } else {
        const parsed = AuditSettingsSchema.safeParse(input);
        if (!parsed.success) {
            return { success: false, error: 'Ongeldige instellingen.' };
        }
        manualApproval = parsed.data.manual_approval;
    }

    if (isAccEnvironment()) {
        return { success: false, error: 'Handmatige goedkeuring is verplicht op de acceptatie-omgeving.' };
    }

    try {
        const rows = await db.select({
            id: schema.feature_flags.id,
            is_active: schema.feature_flags.is_active,
        }).from(schema.feature_flags)
            .where(eq(schema.feature_flags.name, 'manual_approval'))
            .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].is_active : false;

        if (rows.length > 0) {
            await db.update(schema.feature_flags)
                .set({ is_active: manualApproval })
                .where(eq(schema.feature_flags.id, rows[0].id));
        } else {
            await db.insert(schema.feature_flags).values({
                name: 'manual_approval',
                is_active: manualApproval,
                route_match: 'SYSTEM',
            });
        }

        await logFrontendAdminAction({
            action: 'systeem.settings.updated',
            resource: {
                type: 'feature_flag',
                id: rows[0]?.id ? String(rows[0].id) : 'manual_approval',
                label: 'manual_approval',
            },
            before: { manual_approval: oldStatus },
            after: { manual_approval: manualApproval },
        });

        revalidateTag('audit_settings', 'max');
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][updateAuditSettingsAction] Failed to update audit settings:', error);
        return { success: false, error: 'Bijwerken instellingen mislukt.' };
    }
}

export async function getQueueStatusAction(): Promise<ActionResponse<QueueStatusData>> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const mgmtUrl = process.env.AZURE_MANAGEMENT_SERVICE_URL;
    if (!mgmtUrl) {
        return { success: false, error: 'Azure Management Service URL niet geconfigureerd.' };
    }

    try {
        const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
        const res = await fetch(`${mgmtUrl}/api/monitoring/status`, {
            headers: {
                Authorization: `Bearer ${internalToken}`,
            },
            signal: AbortSignal.timeout(2000),
        });

        if (!res.ok) {
            logWarn(`[audit.actions.ts][getQueueStatusAction] Management service monitoring status gaf HTTP ${res.status}`);
            return { success: false, error: `Wachtrij status niet beschikbaar (HTTP ${res.status})` };
        }

        const data = (await res.json()) as QueueStatusData;
        return { success: true, data };
    } catch (error: unknown) {
        const errMsg = error instanceof Error ? error.message : String(error);
        logWarn(`[audit.actions.ts][getQueueStatusAction] Kon management service niet bereiken (VPN of container mogelijk niet actief): ${errMsg}`);
        return { success: false, error: 'Azure Management Service offline of niet bereikbaar.' };
    }
}

async function bulkActionHelper(
    items: { id: string; type: string }[],
    actionFn: (id: string, type: string) => Promise<{ success: boolean; error?: string }>
): Promise<{ success: boolean; error?: string }> {
    const results = await Promise.allSettled(
        items.map((item) => actionFn(item.id, item.type))
    );

    const failures = results.filter((r) => r.status === 'rejected' || !r.value.success);

    revalidatePath('/beheer/logging');

    if (failures.length > 0) {
        return { success: false, error: `${failures.length} items konden niet worden verwerkt.` };
    }

    return { success: true };
}

export async function bulkApproveSignupsAction(
    items: { id: string; type: string }[]
): Promise<{ success: boolean; error?: string }> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };
    return bulkActionHelper(items, approveSignupAction);
}

export async function bulkRejectSignupsAction(
    items: { id: string; type: string }[]
): Promise<{ success: boolean; error?: string }> {
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };
    return bulkActionHelper(items, rejectSignupAction);
}

/** @deprecated M4 compatibility shim; use getStructuredLogsAction instead. */
export async function getSystemLogsAction(
    limit: number = 50,
    source: 'admin' | 'system' = 'admin',
    search: string = ''
): Promise<{ success: boolean; data?: SystemLog[]; totalCount?: number; resolvedNames?: { [key: string]: string }; error?: string }> {
    noStore();
    const admin = await checkAuditAccess();
    if (!admin) return { success: false, error: 'Unauthorized' };

    const parsed = LogFilterSchema.safeParse({
        stream: source === 'admin' ? 'audit' : 'alert',
        search: search.trim() || undefined,
        limit: Math.min(Math.max(limit, 1), 200),
        offset: 0,
    });
    if (!parsed.success) return { success: false, error: 'Ongeldige filter.' };

    try {
        const result = await getStructuredLogsInternal(parsed.data);
        return {
            success: true,
            data: result.logs,
            totalCount: result.totalCount,
            resolvedNames: {},
        };
    } catch (error: unknown) {
        safeConsoleError('[audit.actions.ts][getSystemLogsAction] Failed to fetch logs:', error);
        return { success: false, error: 'Kon logs niet ophalen.' };
    }
}

/** @deprecated M4 compatibility shim; use acknowledgeAlertAction instead. */
export async function acknowledgeSystemLogAction(
    logId: string
): Promise<{ success: boolean; error?: string }> {
    const res = await acknowledgeAlertAction({ logId });
    return res.success ? { success: true } : { success: false, error: res.error };
}
