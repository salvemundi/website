'use client';

import { useCallback, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ClipboardList, Shield } from 'lucide-react';
import { Badge, Stack, Tabs } from '@mantine/core';
import type { AlertGroup, LogFilterInput, LoggingStats, PendingSignup, SystemLog } from '@salvemundi/validations';
import {
    getLogByIdAction,
    getLogCorrelationsAction,
    getLoggingOverviewAction,
    getStructuredLogsAction,
} from '@/server/actions/infrastructure/audit.actions';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import AlertsTab from './audit/AlertsTab';
import HealthAndQueuesTab from './audit/HealthAndQueuesTab';
import LogDetailDrawer from './audit/LogDetailDrawer';
import LoggingStatsHeader, { type OverviewRange } from './audit/LoggingStatsHeader';
import LogsTab, { type LoadLogsResult } from './audit/LogsTab';

type TabId = 'alerts' | 'audit' | 'health' | 'telemetry';
type LogsInput = SystemLog[] | { logs: SystemLog[]; total: number } | undefined;

interface AuditLogIslandInitialData {
    stats?: LoggingStats | null;
    overview?: LoggingStats | null;
    alerts?: { groups: AlertGroup[]; openCount: number };
    alertGroups?: AlertGroup[];
    openAlertsCount?: number;
    auditLogs?: LogsInput;
    auditTotal?: number;
    healthLogs?: LogsInput;
    healthTotal?: number;
    telemetryLogs?: LogsInput;
    telemetryTotal?: number;
    signups?: PendingSignup[];
    manualApproval?: boolean;
}

interface AuditLogIslandProps {
    initialData: AuditLogIslandInitialData;
}

function isTabId(value: string | null): value is TabId {
    return value === 'alerts' || value === 'audit' || value === 'health' || value === 'telemetry';
}

function normalizeLogsSlice(
    input: LogsInput,
    fallbackTotal?: number,
): { logs: SystemLog[]; total: number } {
    if (Array.isArray(input)) {
        return { logs: input, total: fallbackTotal ?? input.length };
    }
    if (input && Array.isArray(input.logs)) {
        return { logs: input.logs, total: input.total };
    }
    return { logs: [], total: fallbackTotal ?? 0 };
}

export default function AuditLogIsland({ initialData }: AuditLogIslandProps) {
    const { showToast } = useBeheerToast();
    const initialStats = initialData.stats ?? initialData.overview ?? null;
    const initialAlertGroups = useMemo(
        (): AlertGroup[] => initialData.alerts?.groups ?? initialData.alertGroups ?? [],
        [initialData.alerts?.groups, initialData.alertGroups],
    );
    const initialOpenAlertsCount =
        initialData.alerts?.openCount ??
        initialData.openAlertsCount ??
        initialStats?.openAlertsCount ??
        initialAlertGroups.filter((g) => !g.acknowledgedAt && !g.resolvedAt).length;
    const initialAudit = normalizeLogsSlice(initialData.auditLogs, initialData.auditTotal);
    const initialHealth = normalizeLogsSlice(initialData.healthLogs, initialData.healthTotal);
    const hasInitialTelemetry = initialData.telemetryLogs !== undefined;
    const initialTelemetry = normalizeLogsSlice(initialData.telemetryLogs, initialData.telemetryTotal);
    const initialSignups = initialData.signups ?? [];
    const initialManualApproval = Boolean(initialData.manualApproval);

    const [activeTab, setActiveTab] = useState<TabId>(initialOpenAlertsCount > 0 ? 'alerts' : 'audit');
    const [range, setRange] = useState<OverviewRange>('14d');
    const [stats, setStats] = useState<LoggingStats | null>(initialStats);
    const [openCount, setOpenCount] = useState<number>(initialOpenAlertsCount);
    const [pendingCount, setPendingCount] = useState<number>(initialSignups.length);
    const [selectedLog, setSelectedLog] = useState<SystemLog | null>(null);
    const [correlations, setCorrelations] = useState<SystemLog[]>([]);
    const [loadingCorrelations, setLoadingCorrelations] = useState<boolean>(false);

    const availableDomains = useMemo((): string[] => {
        const set = new Set<string>();
        for (const item of stats?.domainBreakdown ?? []) {
            if (item.domain) set.add(item.domain);
        }
        for (const group of initialAlertGroups) {
            if (group.domain) set.add(group.domain);
        }
        for (const log of initialAudit.logs) {
            if (log.domain) set.add(log.domain);
        }
        for (const log of initialHealth.logs) {
            if (log.domain) set.add(log.domain);
        }
        return Array.from(set);
    }, [stats, initialAlertGroups, initialAudit.logs, initialHealth.logs]);

    const refreshStats = async (targetRange: OverviewRange = range): Promise<void> => {
        const res = await getLoggingOverviewAction(targetRange);
        if (res.success) setStats(res.data);
    };

    const handleRangeChange = async (nextRange: OverviewRange): Promise<void> => {
        setRange(nextRange);
        const res = await getLoggingOverviewAction(nextRange);
        if (res.success) setStats(res.data);
        else showToast(res.error, 'error');
    };

    const openLogDetails = async (log: SystemLog): Promise<void> => {
        setSelectedLog(log);
        setCorrelations([]);
        setLoadingCorrelations(true);
        const res = await getLogCorrelationsAction(log.id, log.fingerprint);
        if (res.success) {
            setCorrelations(res.data.filter((item) => item.id !== log.id));
        } else {
            showToast(res.error, 'error');
        }
        setLoadingCorrelations(false);
    };

    const closeLogDetails = (): void => {
        setSelectedLog(null);
        setCorrelations([]);
        setLoadingCorrelations(false);
    };

    const openGroup = async (group: AlertGroup): Promise<void> => {
        const res = await getLogByIdAction(group.sampleLogId);
        if (res.success && res.data) {
            await openLogDetails(res.data);
        } else {
            showToast('Kon details van deze melding niet laden', 'error');
        }
    };

    const handleLoadLogs = useCallback((query: LogFilterInput): Promise<LoadLogsResult> => {
        return getStructuredLogsAction(query);
    }, []);

    return (
        <Stack gap="lg" w="100%">
            <LoggingStatsHeader
                stats={stats}
                range={range}
                onRangeChange={(nextRange): void => { void handleRangeChange(nextRange); }}
            />

            <Tabs value={activeTab} onChange={(val): void => { if (isTabId(val)) setActiveTab(val); }}>
                <Tabs.List mb="md">
                    <Tabs.Tab
                        value="alerts"
                        leftSection={<AlertTriangle size={14} />}
                        rightSection={openCount > 0 ? <Badge size="xs" color="error">{openCount}</Badge> : null}
                    >
                        Alerts
                    </Tabs.Tab>
                    <Tabs.Tab value="audit" leftSection={<Shield size={14} />}>Audit</Tabs.Tab>
                    <Tabs.Tab
                        value="health"
                        leftSection={<Activity size={14} />}
                        rightSection={pendingCount > 0 ? <Badge size="xs" color="accent">{pendingCount}</Badge> : null}
                    >
                        {'Health & Wachtrijen'}
                    </Tabs.Tab>
                    <Tabs.Tab value="telemetry" leftSection={<ClipboardList size={14} />}>Alles / Telemetrie</Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="alerts">
                    <AlertsTab
                        initialGroups={initialAlertGroups}
                        initialOpenCount={initialOpenAlertsCount}
                        availableDomains={availableDomains}
                        onSelect={(group): void => { void openGroup(group); }}
                        onChanged={(count): void => {
                            setOpenCount(count);
                            void refreshStats();
                        }}
                    />
                </Tabs.Panel>

                <Tabs.Panel value="audit">
                    <LogsTab
                        title="Beheeracties"
                        stream="audit"
                        initialLogs={initialAudit.logs}
                        initialTotal={initialAudit.total}
                        availableDomains={availableDomains}
                        onSelect={(log): void => { void openLogDetails(log); }}
                        onLoadLogs={handleLoadLogs}
                    />
                </Tabs.Panel>

                <Tabs.Panel value="health">
                    <HealthAndQueuesTab
                        stats={stats}
                        initialSignups={initialSignups}
                        manualApproval={initialManualApproval}
                        initialHealthLogs={initialHealth.logs}
                        initialHealthTotal={initialHealth.total}
                        availableDomains={availableDomains}
                        onSelectLog={(log): void => { void openLogDetails(log); }}
                        onLoadLogs={handleLoadLogs}
                        onPendingChanged={(count): void => {
                            setPendingCount(count);
                            void refreshStats();
                        }}
                    />
                </Tabs.Panel>

                <Tabs.Panel value="telemetry">
                    <LogsTab
                        title="Alle gebeurtenissen"
                        initialLogs={hasInitialTelemetry ? initialTelemetry.logs : undefined}
                        initialTotal={hasInitialTelemetry ? initialTelemetry.total : 0}
                        availableDomains={availableDomains}
                        onSelect={(log): void => { void openLogDetails(log); }}
                        onLoadLogs={handleLoadLogs}
                        showStreamBadge
                    />
                </Tabs.Panel>
            </Tabs>

            <LogDetailDrawer
                opened={selectedLog !== null}
                log={selectedLog}
                correlations={correlations}
                loadingCorrelations={loadingCorrelations}
                onClose={closeLogDetails}
            />
        </Stack>
    );
}
