'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ClipboardList, Shield } from 'lucide-react';
import { Badge, Stack, Tabs } from '@mantine/core';
import type { AlertGroup, LogEnvironmentFilter, LogFilterInput, LoggingStats, PendingSignup, SystemLog } from '@salvemundi/validations';
import {
    getAlertGroupsAction,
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

const LOGGING_PREFS_STORAGE_KEY = 'sm_beheer_logging_prefs_v1';

interface StoredLoggingPrefs {
    range?: unknown;
    environment?: unknown;
    activeTab?: unknown;
}

function isOverviewRange(value: unknown): value is OverviewRange {
    return value === '24h' || value === '7d' || value === '14d' || value === '30d';
}

function isLogEnvironmentFilter(value: unknown): value is LogEnvironmentFilter {
    return value === 'prod' || value === 'acc' || value === 'all';
}

function persistLoggingPrefs(next: {
    range: OverviewRange;
    environment: LogEnvironmentFilter;
    activeTab: TabId;
}): void {
    try {
        localStorage.setItem(LOGGING_PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Ignore storage/privacy mode errors
    }
}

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
    const [environment, setEnvironment] = useState<LogEnvironmentFilter>('prod');
    const [stats, setStats] = useState<LoggingStats | null>(initialStats);
    const [alertGroups, setAlertGroups] = useState<AlertGroup[]>(initialAlertGroups);
    const [openCount, setOpenCount] = useState<number>(initialOpenAlertsCount);
    const [pendingCount, setPendingCount] = useState<number>(initialSignups.length);
    const [selectedLog, setSelectedLog] = useState<SystemLog | null>(null);
    const [correlations, setCorrelations] = useState<SystemLog[]>([]);
    const [loadingCorrelations, setLoadingCorrelations] = useState<boolean>(false);
    const didRestorePrefsRef = useRef(false);

    const availableDomains = useMemo((): string[] => {
        const set = new Set<string>();
        for (const item of stats?.domainBreakdown ?? []) {
            if (item.domain) set.add(item.domain);
        }
        for (const group of alertGroups) {
            if (group.domain) set.add(group.domain);
        }
        for (const log of initialAudit.logs) {
            if (log.domain) set.add(log.domain);
        }
        for (const log of initialHealth.logs) {
            if (log.domain) set.add(log.domain);
        }
        return Array.from(set);
    }, [stats, alertGroups, initialAudit.logs, initialHealth.logs]);

    const refreshStats = useCallback(async (
        targetRange: OverviewRange = range,
        targetEnv: LogEnvironmentFilter = environment
    ): Promise<void> => {
        const res = await getLoggingOverviewAction(targetRange, targetEnv);
        if (res.success) setStats(res.data);
    }, [range, environment]);

    const handleRangeChange = async (nextRange: OverviewRange): Promise<void> => {
        setRange(nextRange);
        persistLoggingPrefs({ range: nextRange, environment, activeTab });
        const res = await getLoggingOverviewAction(nextRange, environment);
        if (res.success) setStats(res.data);
        else showToast(res.error, 'error');
    };

    const handleEnvironmentChange = async (nextEnv: LogEnvironmentFilter): Promise<void> => {
        setEnvironment(nextEnv);
        persistLoggingPrefs({ range, environment: nextEnv, activeTab });
        const [overviewRes, alertsRes] = await Promise.all([
            getLoggingOverviewAction(range, nextEnv),
            getAlertGroupsAction({ environment: nextEnv, includeResolved: false }),
        ]);
        if (overviewRes.success) setStats(overviewRes.data);
        else showToast(overviewRes.error, 'error');
        if (alertsRes.success) {
            setAlertGroups(alertsRes.data.groups);
            setOpenCount(alertsRes.data.openCount);
        }
    };

    const handleTabChange = (val: string | null): void => {
        if (!isTabId(val)) return;
        setActiveTab(val);
        persistLoggingPrefs({ range, environment, activeTab: val });
    };

    useEffect(() => {
        if (didRestorePrefsRef.current) return;
        didRestorePrefsRef.current = true;

        try {
            const raw = localStorage.getItem(LOGGING_PREFS_STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw) as StoredLoggingPrefs;
            const restoredRange = isOverviewRange(parsed.range) ? parsed.range : '14d';
            const restoredEnv = isLogEnvironmentFilter(parsed.environment) ? parsed.environment : 'prod';
            const restoredTab = typeof parsed.activeTab === 'string' && isTabId(parsed.activeTab)
                ? parsed.activeTab
                : null;

            if (restoredRange !== '14d') setRange(restoredRange);
            if (restoredEnv !== 'prod') setEnvironment(restoredEnv);
            if (restoredTab) setActiveTab(restoredTab);

            if (restoredRange !== '14d' || restoredEnv !== 'prod') {
                void Promise.all([
                    getLoggingOverviewAction(restoredRange, restoredEnv),
                    restoredEnv !== 'prod'
                        ? getAlertGroupsAction({ environment: restoredEnv, includeResolved: false })
                        : Promise.resolve(null),
                ]).then(([overviewRes, alertsRes]) => {
                    if (overviewRes.success) setStats(overviewRes.data);
                    if (alertsRes && alertsRes.success) {
                        setAlertGroups(alertsRes.data.groups);
                        setOpenCount(alertsRes.data.openCount);
                    }
                });
            }
        } catch {
            // Ignore corrupt or blocked localStorage
        }
    }, []);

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
        return getStructuredLogsAction({ ...query, environment });
    }, [environment]);

    const isDefaultProdEnv = environment === 'prod';

    return (
        <Stack gap="lg" w="100%">
            <LoggingStatsHeader
                stats={stats}
                range={range}
                onRangeChange={(nextRange): void => { void handleRangeChange(nextRange); }}
                environment={environment}
                onEnvironmentChange={(nextEnv): void => { void handleEnvironmentChange(nextEnv); }}
            />

            <Tabs value={activeTab} onChange={handleTabChange}>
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
                        key={`alerts-${environment}`}
                        environment={environment}
                        initialGroups={alertGroups}
                        initialOpenCount={openCount}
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
                        key={`audit-${environment}`}
                        title="Beheeracties"
                        stream="audit"
                        initialLogs={isDefaultProdEnv ? initialAudit.logs : undefined}
                        initialTotal={isDefaultProdEnv ? initialAudit.total : 0}
                        availableDomains={availableDomains}
                        onSelect={(log): void => { void openLogDetails(log); }}
                        onLoadLogs={handleLoadLogs}
                    />
                </Tabs.Panel>

                <Tabs.Panel value="health">
                    <HealthAndQueuesTab
                        key={`health-${environment}`}
                        stats={stats}
                        initialSignups={initialSignups}
                        manualApproval={initialManualApproval}
                        initialHealthLogs={isDefaultProdEnv ? initialHealth.logs : undefined}
                        initialHealthTotal={isDefaultProdEnv ? initialHealth.total : 0}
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
                        key={`telemetry-${environment}`}
                        title="Alle gebeurtenissen"
                        initialLogs={isDefaultProdEnv && hasInitialTelemetry ? initialTelemetry.logs : undefined}
                        initialTotal={isDefaultProdEnv && hasInitialTelemetry ? initialTelemetry.total : 0}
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
