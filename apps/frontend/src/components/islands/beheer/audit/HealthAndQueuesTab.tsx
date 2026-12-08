'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from '@/components/ui/Link';
import { Shield } from 'lucide-react';
import { Badge, Button, Group, Modal, Paper, SimpleGrid, Stack, Switch, Text, Title } from '@mantine/core';
import type { LogFilterInput, LoggingStats, PendingSignup, QueueInfo, SystemLog } from '@salvemundi/validations';
import {
    approveSignupAction,
    bulkApproveSignupsAction,
    bulkRejectSignupsAction,
    getPendingSignupsAction,
    getQueueStatusAction,
    getStructuredLogsAction,
    rejectSignupAction,
    updateAuditSettingsAction,
} from '@/server/actions/infrastructure/audit.actions';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import LogsTab, { type LoadLogsResult } from './LogsTab';
import PendingTab from './PendingTab';
import QueuesTab from './QueuesTab';

interface QueueDataMap {
    new_users?: QueueInfo;
    sync_existing?: QueueInfo;
}

interface HealthAndQueuesTabProps {
    stats?: LoggingStats | null;
    initialSignups: PendingSignup[];
    manualApproval: boolean;
    initialHealthLogs?: SystemLog[];
    initialHealthTotal?: number;
    availableDomains?: string[];
    onSelectLog: (log: SystemLog) => void;
    onPendingChanged: (count: number) => void;
    onLoadLogs?: (query: LogFilterInput) => Promise<LoadLogsResult>;
}

type ConfirmRejectState =
    | { mode: 'single'; id: string; type: string }
    | { mode: 'bulk'; count: number }
    | null;

function getSyncHealthBadge(status: LoggingStats['lastSyncStatus'] | undefined): { label: string; color: string } {
    switch (status) {
        case 'success':
            return { label: 'Gezond', color: 'success' };
        case 'warning':
            return { label: 'Let op', color: 'accent' };
        case 'failed':
            return { label: 'Mislukt', color: 'error' };
        default:
            return { label: 'Onbekend', color: 'lightPurple' };
    }
}

export default function HealthAndQueuesTab({
    stats,
    initialSignups,
    manualApproval: initialManualApproval,
    initialHealthLogs,
    initialHealthTotal,
    availableDomains,
    onSelectLog,
    onPendingChanged,
    onLoadLogs,
}: HealthAndQueuesTabProps) {
    const { showToast } = useBeheerToast();
    const [signups, setSignups] = useState<PendingSignup[]>(initialSignups);
    const [manualApproval, setManualApproval] = useState(initialManualApproval);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [isProcessing, setIsProcessing] = useState<string | null>(null);
    const [isBulkProcessing, setIsBulkProcessing] = useState<'approve' | 'reject' | null>(null);
    const [queueData, setQueueData] = useState<QueueDataMap | null>(null);
    const [queueError, setQueueError] = useState<string | null>(null);
    const [isLoadingQueues, setIsLoadingQueues] = useState(true);
    const [confirmReject, setConfirmReject] = useState<ConfirmRejectState>(null);

    const updateSignups = (next: PendingSignup[]): void => {
        setSignups(next);
        onPendingChanged(next.length);
    };

    const refreshSignups = async (): Promise<void> => {
        const res = await getPendingSignupsAction();
        if (res.success) updateSignups(res.data);
    };

    const fetchQueues = async (): Promise<void> => {
        setIsLoadingQueues(true);
        setQueueError(null);
        const res = await getQueueStatusAction();
        if (res.success) {
            setQueueData(res.data.queues);
        } else {
            setQueueData(null);
            setQueueError(res.error);
        }
        setIsLoadingQueues(false);
    };

    useEffect(() => {
        let cancelled = false;
        void getQueueStatusAction().then((res) => {
            if (cancelled) return;
            if (res.success) setQueueData(res.data.queues);
            else setQueueError(res.error);
            setIsLoadingQueues(false);
        });
        return () => { cancelled = true; };
    }, []);

    const handleApprove = async (id: string, type: string): Promise<void> => {
        setIsProcessing(id);
        const res = await approveSignupAction(id, type);
        if (res.success) {
            updateSignups(signups.filter((s) => s.id !== id));
            showToast(type === 'membership_renewal' ? 'Verlenging goedgekeurd' : 'Inschrijving goedgekeurd', 'success');
        } else {
            showToast(res.error ?? 'Goedkeuren mislukt', 'error');
        }
        setIsProcessing(null);
    };

    const executeReject = async (id: string, type: string): Promise<void> => {
        setIsProcessing(id);
        const res = await rejectSignupAction(id, type);
        if (res.success) {
            updateSignups(signups.filter((s) => s.id !== id));
            showToast(type === 'membership_renewal' ? 'Verlenging afgewezen' : 'Inschrijving afgewezen', 'info');
        } else {
            showToast(res.error ?? 'Afwijzen mislukt', 'error');
        }
        setIsProcessing(null);
    };

    const executeBulk = async (mode: 'approve' | 'reject'): Promise<void> => {
        if (selectedIds.size === 0) return;
        setIsBulkProcessing(mode);
        const items = signups.filter((s) => selectedIds.has(s.id)).map((s) => ({ id: s.id, type: s.type }));
        const res = mode === 'approve' ? await bulkApproveSignupsAction(items) : await bulkRejectSignupsAction(items);
        if (res.success) {
            updateSignups(signups.filter((s) => !selectedIds.has(s.id)));
            setSelectedIds(new Set());
            showToast(`${items.length} inschrijvingen ${mode === 'approve' ? 'goedgekeurd' : 'afgewezen'}`, mode === 'approve' ? 'success' : 'info');
        } else {
            showToast(res.error ?? 'Bulkactie mislukt', 'error');
        }
        setIsBulkProcessing(null);
    };

    const toggleManualApproval = async (): Promise<void> => {
        const next = !manualApproval;
        setManualApproval(next);
        const res = await updateAuditSettingsAction(next);
        if (res.success) {
            showToast(`Automatische goedkeuring ${next ? 'uitgeschakeld' : 'ingeschakeld'}`, 'success');
        } else {
            showToast(res.error ?? 'Fout bij bijwerken instellingen', 'error');
            setManualApproval(!next);
        }
    };

    const mailDomain = stats?.domainBreakdown.find((d) => d.domain === 'mail');
    const financeDomain = stats?.domainBreakdown.find((d) => d.domain === 'finance');
    const syncDomain = stats?.domainBreakdown.find((d) => d.domain === 'sync');
    const syncBadge = getSyncHealthBadge(stats?.lastSyncStatus);
    const loadHealthLogs = useCallback(
        (query: LogFilterInput): Promise<LoadLogsResult> => {
            if (onLoadLogs) return onLoadLogs(query);
            return getStructuredLogsAction(query);
        },
        [onLoadLogs],
    );

    return (
        <Stack gap="lg">
            <Paper withBorder px="md" py="sm">
                <Group justify="space-between" wrap="nowrap" gap="md">
                    <Group gap="xs" wrap="nowrap">
                        <Text span c={manualApproval ? 'accent' : 'success'} lh={1}>
                            <Shield size={14} />
                        </Text>
                        <Text size="xs" fw={600}>
                            {manualApproval
                                ? 'Handmatige goedkeuring is ACTIEF. Alle aanmeldingen moeten worden goedgekeurd.'
                                : 'Automatische goedkeuring is ACTIEF. Aanmeldingen worden direct verwerkt.'}
                        </Text>
                    </Group>
                    <Switch
                        checked={manualApproval}
                        onChange={(): void => { void toggleManualApproval(); }}
                        color={manualApproval ? 'accent' : 'success'}
                        aria-label="Toggle handmatige goedkeuring"
                    />
                </Group>
            </Paper>

            <Paper withBorder p="md">
                <Stack gap="sm">
                    <Title order={4}>Mail &amp; Service Health</Title>
                    <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                        <Paper withBorder p="sm">
                            <Stack gap={4}>
                                <Text size="xs" fw={600} c="dimmed" tt="uppercase">Mail Service</Text>
                                <Group gap="xs">
                                    <Badge color={(mailDomain?.errorCount ?? 0) > 0 ? 'error' : 'success'}>
                                        {(mailDomain?.errorCount ?? 0) > 0 ? `${mailDomain?.errorCount} fouten` : 'Gezond'}
                                    </Badge>
                                </Group>
                                <Text size="xs" c="dimmed">
                                    {mailDomain ? `${mailDomain.count} mail-events verwerkt` : 'Geen recente mail-events'}
                                </Text>
                            </Stack>
                        </Paper>

                        <Paper withBorder p="sm">
                            <Stack gap={4}>
                                <Text size="xs" fw={600} c="dimmed" tt="uppercase">Azure Sync</Text>
                                <Group gap="xs">
                                    <Badge color={syncBadge.color}>{syncBadge.label}</Badge>
                                </Group>
                                <Text size="xs" c="dimmed">
                                    {stats?.lastSyncAt
                                        ? `Laatste run ${formatDate(stats.lastSyncAt, 'dd-MM-yyyy HH:mm')}`
                                        : `${syncDomain?.count ?? 0} sync-events`}
                                </Text>
                            </Stack>
                        </Paper>

                        <Paper withBorder p="sm">
                            <Stack gap={4}>
                                <Text size="xs" fw={600} c="dimmed" tt="uppercase">Finance &amp; Provisioning</Text>
                                <Group gap="xs">
                                    <Badge color={queueData ? 'success' : queueError ? 'accent' : 'lightPurple'}>
                                        {queueData ? 'Online' : queueError ? 'Offline' : 'Controleren'}
                                    </Badge>
                                </Group>
                                <Text size="xs" c="dimmed">
                                    {financeDomain ? `${financeDomain.count} events (${financeDomain.errorCount} fouten)` : 'Geen recente betaal-events'}
                                </Text>
                            </Stack>
                        </Paper>
                    </SimpleGrid>
                </Stack>
            </Paper>

            <PendingTab
                isProcessing={isProcessing}
                isBulkProcessing={isBulkProcessing}
                filteredSignups={signups}
                selectedIds={selectedIds}
                onToggleSelectAll={(): void => setSelectedIds(selectedIds.size === signups.length ? new Set() : new Set(signups.map((s) => s.id)))}
                onToggleSelectOne={(id): void => {
                    const next = new Set(selectedIds);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    setSelectedIds(next);
                }}
                onApprove={(id, type): void => { void handleApprove(id, type); }}
                onReject={(id, type): void => setConfirmReject({ mode: 'single', id, type })}
                onBulkApprove={(): void => { void executeBulk('approve'); }}
                onBulkReject={(): void => {
                    if (selectedIds.size > 0) {
                        setConfirmReject({ mode: 'bulk', count: selectedIds.size });
                    }
                }}
                onRefresh={(): void => { void refreshSignups(); }}
            />

            <QueuesTab queueData={queueData} isLoading={isLoadingQueues} error={queueError} onRefresh={(): void => { void fetchQueues(); }} />

            <LogsTab
                title="Health-geschiedenis"
                stream="health"
                initialLogs={initialHealthLogs}
                initialTotal={initialHealthTotal}
                availableDomains={availableDomains}
                onSelect={onSelectLog}
                onLoadLogs={loadHealthLogs}
                actions={<Button component={Link} href="/beheer/sync" size="xs">Sync beheren</Button>}
            />

            <Modal
                opened={confirmReject !== null}
                onClose={(): void => setConfirmReject(null)}
                title="Inschrijving afwijzen"
            >
                <Stack gap="md">
                    <Text size="sm">
                        {confirmReject?.mode === 'bulk'
                            ? `Weet je zeker dat je ${confirmReject.count} inschrijvingen wilt afwijzen?`
                            : `Weet je zeker dat je deze ${confirmReject?.type === 'membership_renewal' ? 'verlenging' : 'inschrijving'} wilt afwijzen?`}
                    </Text>
                    <Group justify="flex-end">
                        <Button type="button" variant="subtle" onClick={(): void => setConfirmReject(null)}>
                            Annuleren
                        </Button>
                        <Button
                            type="button"
                            color="error"
                            loading={isProcessing !== null || isBulkProcessing === 'reject'}
                            onClick={(): void => {
                                const target = confirmReject;
                                setConfirmReject(null);
                                if (!target) return;
                                if (target.mode === 'single') {
                                    void executeReject(target.id, target.type);
                                } else {
                                    void executeBulk('reject');
                                }
                            }}
                        >
                            Afwijzen
                        </Button>
                    </Group>
                </Stack>
            </Modal>
        </Stack>
    );
}
