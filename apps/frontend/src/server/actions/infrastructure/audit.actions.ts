'use server';

import { revalidatePath, revalidateTag, unstable_noStore as noStore } from 'next/cache';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import {
    AuditSettingsSchema,
    LogDomainSchema,
    LogEnvironmentFilterSchema,
    LogFilterSchema,
    LogSeveritySchema,
    ResolveAlertSchema,
    ResolveAllOpenAlertsSchema,
    type AlertGroup,
    type AuditSettings,
    type LogDomain,
    type LogEnvironmentFilter,
    type LogFilterInput,
    type LoggingStats,
    type LogSeverity,
    type PendingSignup,
    type ResolveAlertInput,
    type ResolveAllOpenAlertsInput,
    type SystemLog,
} from '@salvemundi/validations';
import { isAccEnvironment } from '@/lib/config/feature-flags';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { type BeheerUser } from '@/server/auth/auth-utils';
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

interface GroupedAlertFilterOptions {
    environment?: LogEnvironmentFilter;
    includeResolved?: boolean;
    domain?: LogDomain;
    severity?: LogSeverity;
    search?: string;
    limit?: number;
}

const GroupedAlertFilterSchema = z.object({
    environment: LogEnvironmentFilterSchema.optional(),
    includeResolved: z.boolean().optional(),
    domain: LogDomainSchema.optional(),
    severity: LogSeveritySchema.optional(),
    search: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
});

function actorLabelOf(user: BeheerUser): string {
    return `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.name || user.email;
}

const executeGetLoggingOverview = withBeheerAction<
    { range: OverviewRange; environment: LogEnvironmentFilter },
    { range: OverviewRange; environment: LogEnvironmentFilter },
    ActionResponse<LoggingStats>
>({
    actionName: 'audit.getLoggingOverviewAction',
    feature: 'logging',
    fallbackErrorMessage: 'Kon statistieken niet ophalen.',
    audit: false,
    handler: async ({ range, environment }) => {
        noStore();
        const parsedEnv = LogEnvironmentFilterSchema.safeParse(environment);
        if (!parsedEnv.success) return { success: false, error: 'Ongeldige omgevingsfilter.' };

        const stats = await getLoggingOverviewInternal(range, parsedEnv.data);
        return { success: true, data: stats };
    },
});

export async function getLoggingOverviewAction(
    range: OverviewRange = '7d',
    environment: LogEnvironmentFilter = 'prod'
): Promise<ActionResponse<LoggingStats>> {
    return executeGetLoggingOverview({ range, environment });
}

export async function getLoggingStatsAction(): Promise<ActionResponse<LoggingStats>> {
    return getLoggingOverviewAction('14d', 'prod');
}

const executeGetGroupedAlerts = withBeheerAction({
    actionName: 'audit.getGroupedAlertsAction',
    feature: 'logging',
    schema: GroupedAlertFilterSchema,
    validationErrorMessage: 'Ongeldige filter.',
    fallbackErrorMessage: 'Kon meldingen niet ophalen.',
    audit: false,
    handler: async (parsed): Promise<ActionResponse<AlertGroup[]>> => {
        noStore();
        const groups = await getGroupedAlertsInternal(parsed);
        return { success: true, data: groups };
    },
});

export async function getGroupedAlertsAction(
    options: GroupedAlertFilterOptions = {}
): Promise<ActionResponse<AlertGroup[]>> {
    return executeGetGroupedAlerts(options);
}

const executeGetAlertGroups = withBeheerAction({
    actionName: 'audit.getAlertGroupsAction',
    feature: 'logging',
    schema: GroupedAlertFilterSchema,
    validationErrorMessage: 'Ongeldige filter.',
    fallbackErrorMessage: 'Kon meldingen niet ophalen.',
    audit: false,
    handler: async (parsed): Promise<ActionResponse<{ groups: AlertGroup[]; openCount: number }>> => {
        noStore();
        return { success: true, data: await getAlertGroupsInternal(parsed) };
    },
});

export async function getAlertGroupsAction(
    options: GroupedAlertFilterOptions = {}
): Promise<ActionResponse<{ groups: AlertGroup[]; openCount: number }>> {
    return executeGetAlertGroups(options);
}

const executeGetStructuredLogs = withBeheerAction({
    actionName: 'audit.getStructuredLogsAction',
    feature: 'logging',
    schema: LogFilterSchema,
    validationErrorMessage: 'Ongeldige filter.',
    fallbackErrorMessage: 'Kon logs niet ophalen.',
    audit: false,
    handler: async (parsed): Promise<ActionResponse<{ logs: SystemLog[]; totalCount: number; hasMore: boolean }>> => {
        noStore();
        return { success: true, data: await getStructuredLogsInternal(parsed) };
    },
});

export async function getStructuredLogsAction(
    filters: LogFilterInput = {}
): Promise<ActionResponse<{ logs: SystemLog[]; totalCount: number; hasMore: boolean }>> {
    return executeGetStructuredLogs(filters);
}

export async function getFilteredLogsAction(
    input: LogFilterInput
): Promise<ActionResponse<{ logs: SystemLog[]; totalCount: number }>> {
    return getStructuredLogsAction(input);
}

const executeGetLogCorrelations = withBeheerAction<
    { id: string; fingerprint?: string | null },
    { id: string; fingerprint?: string | null },
    ActionResponse<SystemLog[]>
>({
    actionName: 'audit.getLogCorrelationsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Kon gerelateerde meldingen niet ophalen.',
    audit: false,
    handler: async ({ id, fingerprint }) => {
        noStore();
        if (!id && !fingerprint) return { success: true, data: [] };
        return { success: true, data: await getLogCorrelationsInternal(id, fingerprint) };
    },
});

export async function getLogCorrelationsAction(
    id: string,
    fingerprint?: string | null
): Promise<ActionResponse<SystemLog[]>> {
    return executeGetLogCorrelations({ id, fingerprint });
}

const executeGetCorrelatedLogs = withBeheerAction<string, string, ActionResponse<SystemLog[]>>({
    actionName: 'audit.getCorrelatedLogsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Kon gerelateerde meldingen niet ophalen.',
    audit: false,
    handler: async (fingerprint) => {
        noStore();
        if (!fingerprint) return { success: true, data: [] };
        return { success: true, data: await getCorrelatedLogsInternal(fingerprint) };
    },
});

export async function getCorrelatedLogsAction(fingerprint: string): Promise<ActionResponse<SystemLog[]>> {
    return executeGetCorrelatedLogs(fingerprint);
}

const executeGetLogById = withBeheerAction<string, string, ActionResponse<SystemLog | null>>({
    actionName: 'audit.getLogByIdAction',
    feature: 'logging',
    fallbackErrorMessage: 'Kon logregel niet ophalen.',
    audit: false,
    handler: async (logId) => {
        noStore();
        return { success: true, data: await getSystemLogByIdInternal(logId) };
    },
});

export async function getLogByIdAction(logId: string): Promise<ActionResponse<SystemLog | null>> {
    return executeGetLogById(logId);
}

const executeAcknowledgeAlert = withBeheerAction<
    { logId?: string; logIds?: string[]; fingerprint?: string; fingerprints?: string[] },
    { logId?: string; logIds?: string[]; fingerprint?: string; fingerprints?: string[] },
    ActionResponse<{ updated: number; updatedCount: number }>
>({
    actionName: 'audit.acknowledgeAlertAction',
    feature: 'logging',
    fallbackErrorMessage: 'Markeren als gezien mislukt.',
    audit: { action: 'systeem.alert.acknowledged' },
    handler: async (input, ctx) => {
        const hasTarget =
            Boolean(input.logId) ||
            Boolean(input.fingerprint) ||
            (input.logIds !== undefined && input.logIds.length > 0) ||
            (input.fingerprints !== undefined && input.fingerprints.length > 0);
        if (!hasTarget) return { success: false, error: 'Geen melding opgegeven.' };

        const updated = await acknowledgeAlertsInternal(input);
        const targetId = input.logId ?? input.fingerprint ?? input.logIds?.[0] ?? input.fingerprints?.[0] ?? 'bulk';
        ctx.setAudit({
            resource: { type: 'alert', id: targetId, label: `${updated} melding(en)` },
            after: { acknowledged_count: updated },
            metadata: {
                log_ids_count: input.logIds?.length ?? (input.logId ? 1 : 0),
                fingerprints_count: input.fingerprints?.length ?? (input.fingerprint ? 1 : 0),
            },
        });
        revalidatePath('/beheer/logging');
        revalidatePath('/beheer');
        return { success: true, data: { updated, updatedCount: updated } };
    },
});

export async function acknowledgeAlertAction(input: {
    logId?: string;
    logIds?: string[];
    fingerprint?: string;
    fingerprints?: string[];
}): Promise<ActionResponse<{ updated: number; updatedCount: number }>> {
    return executeAcknowledgeAlert(input);
}

const executeResolveAlert = withBeheerAction({
    actionName: 'audit.resolveAlertAction',
    feature: 'logging',
    schema: ResolveAlertSchema,
    validationErrorMessage: 'Ongeldige invoer.',
    fallbackErrorMessage: 'Oplossen van melding mislukt.',
    audit: { action: 'systeem.alert.resolved' },
    handler: async (parsed, ctx): Promise<ActionResponse<{ updated: number; updatedCount: number }>> => {
        const updated = await resolveAlertsInternal({
            logId: parsed.logId,
            logIds: parsed.logIds,
            fingerprint: parsed.fingerprint,
            fingerprints: parsed.fingerprints,
            resolvedBy: actorLabelOf(ctx.user),
            resolutionNote: parsed.resolution_note ?? null,
        });
        const targetId = parsed.logId ?? parsed.fingerprint ?? parsed.logIds?.[0] ?? parsed.fingerprints?.[0] ?? 'bulk';
        ctx.setAudit({
            resource: { type: 'alert', id: targetId, label: `${updated} melding(en)` },
            after: { resolved_count: updated, resolution_note: parsed.resolution_note ?? null },
            metadata: {
                log_ids_count: parsed.logIds?.length ?? (parsed.logId ? 1 : 0),
                fingerprints_count: parsed.fingerprints?.length ?? (parsed.fingerprint ? 1 : 0),
            },
        });
        revalidatePath('/beheer/logging');
        revalidatePath('/beheer');
        return { success: true, data: { updated, updatedCount: updated } };
    },
});

export async function resolveAlertAction(
    input: ResolveAlertInput
): Promise<ActionResponse<{ updated: number; updatedCount: number }>> {
    return executeResolveAlert(input);
}

const executeResolveAllOpenAlerts = withBeheerAction({
    actionName: 'audit.resolveAllOpenAlertsAction',
    feature: 'logging',
    schema: ResolveAllOpenAlertsSchema,
    validationErrorMessage: 'Ongeldige invoer.',
    fallbackErrorMessage: 'Oplossen van openstaande meldingen mislukt.',
    audit: { action: 'systeem.alert.resolved_all' },
    handler: async (parsed, ctx): Promise<ActionResponse<{ updated: number; updatedCount: number }>> => {
        const updated = await resolveAllOpenAlertsInternal({
            domain: parsed.domain,
            severity: parsed.severity,
            search: parsed.search,
            resolvedBy: actorLabelOf(ctx.user),
            resolutionNote: parsed.resolution_note ?? null,
        });
        ctx.setAudit({
            resource: { type: 'alert', id: parsed.domain ?? 'all', label: `${updated} openstaande melding(en)` },
            after: { resolved_count: updated, resolution_note: parsed.resolution_note ?? null },
            metadata: {
                domain: parsed.domain ?? null,
                severity: parsed.severity ?? null,
                search: parsed.search ?? null,
            },
        });
        revalidatePath('/beheer/logging');
        revalidatePath('/beheer');
        return { success: true, data: { updated, updatedCount: updated } };
    },
});

export async function resolveAllOpenAlertsAction(
    input: ResolveAllOpenAlertsInput = {}
): Promise<ActionResponse<{ updated: number; updatedCount: number }>> {
    return executeResolveAllOpenAlerts(input);
}

const executeGetPendingSignups = withBeheerAction<void, void, ActionResponse<PendingSignup[]>>({
    actionName: 'audit.getPendingSignupsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Kon inschrijvingen niet ophalen.',
    audit: false,
    handler: async () => {
        noStore();
        const aggregated = await getPendingSignupsInternal();
        return { success: true, data: aggregated };
    },
});

export async function getPendingSignupsAction(): Promise<ActionResponse<PendingSignup[]>> {
    return executeGetPendingSignups(undefined);
}

const executeApproveSignup = withBeheerAction<
    { id: string; type: string },
    { id: string; type: string },
    { success: boolean; error?: string }
>({
    actionName: 'audit.approveSignupAction',
    feature: 'logging',
    fallbackErrorMessage: 'Goedkeuren mislukt.',
    audit: { action: 'leden.signup.approved' },
    handler: async ({ id, type }, ctx) => {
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
        const tx = await db.query.transactions.findFirst({
            columns: { user_id: true, first_name: true, last_name: true },
            where: eq(schema.transactions.mollie_id, id),
        });

        if (tx && (tx.first_name || tx.last_name)) {
            userName = `${tx.first_name || ''} ${tx.last_name || ''}`.trim();
        }

        if (type === 'membership_renewal' && tx?.user_id) {
            const { renewMembershipAction } = await import('@/server/actions/beheer/leden/beheer-leden-membership.actions');
            await renewMembershipAction(tx.user_id, 12);
        }

        await db
            .update(schema.transactions)
            .set({ approval_status: 'approved' })
            .where(eq(schema.transactions.mollie_id, id));

        ctx.setAudit({
            resource: {
                type: 'transaction',
                id,
                label: userName !== 'Onbekend' ? userName : id,
            },
            before: { approval_status: 'pending' },
            after: { approval_status: 'approved' },
            metadata: {
                type,
                user_id: tx?.user_id ?? null,
                ...(type === 'membership_renewal' ? { duur: '12 maanden' } : {}),
            },
        });

        revalidatePath('/beheer/logging');
        return { success: true };
    },
});

export async function approveSignupAction(
    id: string,
    type: string
): Promise<{ success: boolean; error?: string }> {
    return executeApproveSignup({ id, type });
}

const executeRejectSignup = withBeheerAction<
    { id: string; type: string },
    { id: string; type: string },
    { success: boolean; error?: string }
>({
    actionName: 'audit.rejectSignupAction',
    feature: 'logging',
    fallbackErrorMessage: 'Afwijzen mislukt.',
    audit: { action: 'leden.signup.rejected' },
    handler: async ({ id, type }, ctx) => {
        await db
            .update(schema.transactions)
            .set({ approval_status: 'rejected' })
            .where(eq(schema.transactions.mollie_id, id));

        ctx.setAudit({
            resource: { type: 'transaction', id, label: id },
            before: { approval_status: 'pending' },
            after: { approval_status: 'rejected' },
            metadata: { type },
        });

        revalidatePath('/beheer/logging');
        return { success: true };
    },
});

export async function rejectSignupAction(
    id: string,
    type: string
): Promise<{ success: boolean; error?: string }> {
    return executeRejectSignup({ id, type });
}

const executeGetAuditSettings = withBeheerAction<void, void, ActionResponse<{ manual_approval: boolean }>>({
    actionName: 'audit.getAuditSettingsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Kon instellingen niet ophalen.',
    audit: false,
    handler: async () => {
        if (isAccEnvironment()) {
            return { success: true, data: { manual_approval: true } };
        }

        try {
            const rows = await db
                .select({
                    is_active: schema.feature_flags.is_active,
                })
                .from(schema.feature_flags)
                .where(eq(schema.feature_flags.name, 'manual_approval'))
                .limit(1);
            return { success: true, data: { manual_approval: rows.length > 0 ? !!rows[0].is_active : false } };
        } catch (error: unknown) {
            safeConsoleError('[audit.actions.ts][getAuditSettingsAction] Failed to fetch audit settings:', error);
            return { success: true, data: { manual_approval: false } };
        }
    },
});

export async function getAuditSettingsAction(): Promise<ActionResponse<{ manual_approval: boolean }>> {
    return executeGetAuditSettings(undefined);
}

const executeUpdateAuditSettings = withBeheerAction<
    boolean | AuditSettings,
    boolean | AuditSettings,
    { success: boolean; error?: string }
>({
    actionName: 'audit.updateAuditSettingsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Bijwerken instellingen mislukt.',
    audit: { action: 'systeem.settings.updated' },
    handler: async (input, ctx) => {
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

        const rows = await db
            .select({
                id: schema.feature_flags.id,
                is_active: schema.feature_flags.is_active,
            })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.name, 'manual_approval'))
            .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].is_active : false;

        if (rows.length > 0) {
            await db
                .update(schema.feature_flags)
                .set({ is_active: manualApproval })
                .where(eq(schema.feature_flags.id, rows[0].id));
        } else {
            await db.insert(schema.feature_flags).values({
                name: 'manual_approval',
                is_active: manualApproval,
                route_match: 'SYSTEM',
            });
        }

        ctx.setAudit({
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
    },
});

export async function updateAuditSettingsAction(
    input: boolean | AuditSettings
): Promise<{ success: boolean; error?: string }> {
    return executeUpdateAuditSettings(input);
}

const executeGetQueueStatus = withBeheerAction<void, void, ActionResponse<QueueStatusData>>({
    actionName: 'audit.getQueueStatusAction',
    feature: 'logging',
    fallbackErrorMessage: 'Azure Management Service offline of niet bereikbaar.',
    audit: false,
    handler: async () => {
        noStore();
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
            logWarn(
                `[audit.actions.ts][getQueueStatusAction] Kon management service niet bereiken (VPN of container mogelijk niet actief): ${errMsg}`
            );
            return { success: false, error: 'Azure Management Service offline of niet bereikbaar.' };
        }
    },
});

export async function getQueueStatusAction(): Promise<ActionResponse<QueueStatusData>> {
    return executeGetQueueStatus(undefined);
}

async function bulkActionHelper(
    items: { id: string; type: string }[],
    actionFn: (id: string, type: string) => Promise<{ success: boolean; error?: string }>
): Promise<{ success: boolean; error?: string }> {
    const results = await Promise.allSettled(items.map((item) => actionFn(item.id, item.type)));
    const failures = results.filter((r) => r.status === 'rejected' || !r.value.success);

    revalidatePath('/beheer/logging');

    if (failures.length > 0) {
        return { success: false, error: `${failures.length} items konden niet worden verwerkt.` };
    }

    return { success: true };
}

const executeBulkApproveSignups = withBeheerAction<
    { id: string; type: string }[],
    { id: string; type: string }[],
    { success: boolean; error?: string }
>({
    actionName: 'audit.bulkApproveSignupsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Goedkeuren mislukt.',
    audit: false,
    handler: async (items) => bulkActionHelper(items, approveSignupAction),
});

export async function bulkApproveSignupsAction(
    items: { id: string; type: string }[]
): Promise<{ success: boolean; error?: string }> {
    return executeBulkApproveSignups(items);
}

const executeBulkRejectSignups = withBeheerAction<
    { id: string; type: string }[],
    { id: string; type: string }[],
    { success: boolean; error?: string }
>({
    actionName: 'audit.bulkRejectSignupsAction',
    feature: 'logging',
    fallbackErrorMessage: 'Afwijzen mislukt.',
    audit: false,
    handler: async (items) => bulkActionHelper(items, rejectSignupAction),
});

export async function bulkRejectSignupsAction(
    items: { id: string; type: string }[]
): Promise<{ success: boolean; error?: string }> {
    return executeBulkRejectSignups(items);
}
