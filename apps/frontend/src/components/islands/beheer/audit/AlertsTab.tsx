'use client';

import { useMemo, useState } from 'react';
import { CheckCheck, RefreshCw, Search } from 'lucide-react';
import {
    ActionIcon,
    Badge,
    Button,
    Checkbox,
    Divider,
    Group,
    Modal,
    Paper,
    Select,
    Stack,
    Switch,
    Table,
    Text,
    Textarea,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import type { AlertGroup, LogDomain, LogEnvironmentFilter, LogSeverity } from '@salvemundi/validations';
import {
    acknowledgeAlertAction,
    getAlertGroupsAction,
    resolveAlertAction,
    resolveAllOpenAlertsAction,
} from '@/server/actions/infrastructure/audit.actions';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import { buildDomainOptions, resolveDomainLabel, SEVERITY_OPTIONS, severityColor, severityLabel } from './log-ui';

interface AlertsTabProps {
    environment?: LogEnvironmentFilter;
    initialGroups: AlertGroup[];
    initialOpenCount: number;
    availableDomains?: string[];
    onSelect: (group: AlertGroup) => void;
    onChanged: (openCount: number) => void;
}

interface AlertFilters {
    search: string;
    domain: LogDomain | null;
    severity: LogSeverity | null;
    includeResolved: boolean;
}

type ResolveModalMode =
    | { kind: 'single'; group: AlertGroup }
    | { kind: 'selected'; groups: AlertGroup[] }
    | { kind: 'all' };

function groupStatus(group: AlertGroup): { label: string; color: string } {
    if (group.resolvedAt) return { label: 'Opgelost', color: 'success' };
    if (group.acknowledgedAt) return { label: 'Gezien', color: 'lightPurple' };
    return { label: 'Open', color: 'error' };
}

function buildTargetPayload(targetGroups: AlertGroup[]): { fingerprints: string[] } {
    return {
        fingerprints: targetGroups.map((g) => g.fingerprint),
    };
}

export default function AlertsTab({
    environment = 'prod',
    initialGroups,
    initialOpenCount,
    availableDomains,
    onSelect,
    onChanged,
}: AlertsTabProps) {
    const { showToast } = useBeheerToast();
    const [groups, setGroups] = useState<AlertGroup[]>(initialGroups);
    const domainOptions = useMemo(
        () => buildDomainOptions([...(availableDomains ?? []), ...groups.map((g) => g.domain)]),
        [availableDomains, groups],
    );
    const [openCount, setOpenCount] = useState(initialOpenCount);
    const [loading, setLoading] = useState(false);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [domain, setDomain] = useState<LogDomain | null>(null);
    const [severity, setSeverity] = useState<LogSeverity | null>(null);
    const [includeResolved, setIncludeResolved] = useState(false);
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
    const [resolveModal, setResolveModal] = useState<ResolveModalMode | null>(null);
    const [note, setNote] = useState('');

    const unresolvedGroups = useMemo(
        () => groups.filter((g) => !g.resolvedAt),
        [groups],
    );

    const selectedGroups = useMemo(
        () => unresolvedGroups.filter((g) => selectedKeys.includes(g.fingerprint)),
        [unresolvedGroups, selectedKeys],
    );

    const allSelected = unresolvedGroups.length > 0 && selectedGroups.length === unresolvedGroups.length;
    const someSelected = selectedGroups.length > 0 && selectedGroups.length < unresolvedGroups.length;

    const load = async (next: Partial<AlertFilters> = {}) => {
        const filters: AlertFilters = { search, domain, severity, includeResolved, ...next };
        setSearch(filters.search);
        setDomain(filters.domain);
        setSeverity(filters.severity);
        setIncludeResolved(filters.includeResolved);
        setLoading(true);
        const res = await getAlertGroupsAction({
            environment,
            includeResolved: filters.includeResolved,
            ...(filters.domain ? { domain: filters.domain } : {}),
            ...(filters.severity ? { severity: filters.severity } : {}),
            ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
        });
        if (res.success) {
            setGroups(res.data.groups);
            setOpenCount(res.data.openCount);
            setSelectedKeys([]);
            onChanged(res.data.openCount);
        } else {
            showToast(res.error, 'error');
        }
        setLoading(false);
    };

    const toggleSelectAll = () => {
        if (allSelected) {
            setSelectedKeys([]);
        } else {
            setSelectedKeys(unresolvedGroups.map((g) => g.fingerprint));
        }
    };

    const toggleSelectOne = (fingerprint: string) => {
        setSelectedKeys((prev) =>
            prev.includes(fingerprint)
                ? prev.filter((k) => k !== fingerprint)
                : [...prev, fingerprint],
        );
    };

    const acknowledge = async (targetGroups: AlertGroup[], key: string) => {
        setBusyKey(key);
        const { fingerprints } = buildTargetPayload(targetGroups);
        const res = await acknowledgeAlertAction({ fingerprints });
        if (res.success) {
            showToast(
                targetGroups.length > 1
                    ? `${res.data.updated} meldingen gemarkeerd als gezien`
                    : 'Melding gemarkeerd als gezien',
                'success',
            );
        } else {
            showToast(res.error, 'error');
        }
        setBusyKey(null);
        await load();
    };

    const submitResolve = async () => {
        if (!resolveModal) return;
        const resolutionNote = note.trim() ? note.trim() : null;
        setBusyKey('modal');

        const res = resolveModal.kind === 'all'
            ? await resolveAllOpenAlertsAction({
                ...(domain ? { domain } : {}),
                ...(severity ? { severity } : {}),
                ...(search.trim() ? { search: search.trim() } : {}),
                resolution_note: resolutionNote,
            })
            : await (async () => {
                const targetGroups = resolveModal.kind === 'single' ? [resolveModal.group] : resolveModal.groups;
                const { fingerprints } = buildTargetPayload(targetGroups);
                return resolveAlertAction({
                    fingerprints,
                    resolution_note: resolutionNote,
                });
            })();

        if (res.success) {
            showToast(
                res.data.updated === 1
                    ? 'Melding opgelost'
                    : `${res.data.updated} meldingen opgelost`,
                'success',
            );
        } else {
            showToast(res.error, 'error');
        }

        setBusyKey(null);
        setResolveModal(null);
        setNote('');
        await load();
    };

    const modalTitle = resolveModal?.kind === 'all'
        ? 'Alle openstaande meldingen oplossen'
        : resolveModal?.kind === 'selected'
            ? `${resolveModal.groups.length} geselecteerde meldingen oplossen`
            : 'Melding oplossen';

    const modalDescription = resolveModal?.kind === 'all'
        ? 'Alle openstaande meldingen binnen het huidige filter worden gemarkeerd als opgelost.'
        : resolveModal?.kind === 'selected'
            ? `Je lost ${resolveModal.groups.length} geselecteerde meldingsgroepen (${resolveModal.groups.reduce((sum, g) => sum + g.count, 0)} voorvallen) in één keer op.`
            : (resolveModal?.group.summary ?? resolveModal?.group.action ?? '');

    return (
        <Paper withBorder style={{ overflow: 'hidden' }}>
            <Group justify="space-between" align="flex-end" p="lg" wrap="wrap" gap="md">
                <Stack gap="sm">
                    <Group gap="xs">
                        <Title order={4}>Meldingen</Title>
                        <Badge color={openCount > 0 ? 'error' : 'success'}>{openCount} open</Badge>
                    </Group>
                    <Group gap="sm" wrap="wrap">
                        <TextInput
                            size="xs"
                            placeholder="Zoeken..."
                            value={search}
                            onChange={(e) => setSearch(e.currentTarget.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') void load({ search: e.currentTarget.value }); }}
                            leftSection={<Search size={14} />}
                            w={{ base: 160, md: 220 }}
                        />
                        <Select
                            size="xs"
                            placeholder="Domein"
                            data={domainOptions}
                            value={domain}
                            onChange={(v) => { void load({ domain: v as LogDomain | null }); }}
                            clearable
                            w={150}
                        />
                        <Select
                            size="xs"
                            placeholder="Ernst"
                            data={SEVERITY_OPTIONS}
                            value={severity}
                            onChange={(v) => { void load({ severity: v as LogSeverity | null }); }}
                            clearable
                            w={150}
                        />
                        <Switch
                            size="xs"
                            label="Toon opgelost"
                            checked={includeResolved}
                            onChange={(e) => { void load({ includeResolved: e.currentTarget.checked }); }}
                        />
                    </Group>
                </Stack>
                <Group gap="xs" wrap="wrap">
                    {selectedGroups.length > 0 && (
                        <>
                            <Button
                                type="button"
                                size="xs"
                                variant="light"
                                loading={busyKey === 'bulk-ack'}
                                onClick={() => { void acknowledge(selectedGroups, 'bulk-ack'); }}
                            >
                                Gezien ({selectedGroups.length})
                            </Button>
                            <Button
                                type="button"
                                size="xs"
                                color="success"
                                onClick={() => setResolveModal({ kind: 'selected', groups: selectedGroups })}
                            >
                                Oplossen ({selectedGroups.length})
                            </Button>
                        </>
                    )}
                    {unresolvedGroups.length > 0 && selectedGroups.length === 0 && (
                        <Button
                            type="button"
                            size="xs"
                            variant="light"
                            color="success"
                            leftSection={<CheckCheck size={14} />}
                            onClick={() => setResolveModal({ kind: 'all' })}
                        >
                            Alles oplossen
                        </Button>
                    )}
                    <Tooltip label="Vernieuwen">
                        <ActionIcon type="button" size="lg" loading={loading} onClick={() => { void load(); }} aria-label="Vernieuwen">
                            <RefreshCw size={18} />
                        </ActionIcon>
                    </Tooltip>
                </Group>
            </Group>

            <Divider />

            <Table.ScrollContainer minWidth={860}>
                <Table highlightOnHover verticalSpacing="md" horizontalSpacing="lg">
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th w={40}>
                                <Checkbox
                                    size="xs"
                                    aria-label="Selecteer alle openstaande meldingen"
                                    checked={allSelected}
                                    indeterminate={someSelected}
                                    disabled={unresolvedGroups.length === 0}
                                    onChange={toggleSelectAll}
                                />
                            </Table.Th>
                            <Table.Th>Melding</Table.Th>
                            <Table.Th>Domein</Table.Th>
                            <Table.Th>Voorvallen</Table.Th>
                            <Table.Th>Eerst / laatst gezien</Table.Th>
                            <Table.Th ta="center">Status</Table.Th>
                            <Table.Th ta="right">Acties</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {groups.map((group) => {
                            const status = groupStatus(group);
                            const sev = group.severity ?? 'error';
                            const done = Boolean(group.resolvedAt);
                            const isSelected = selectedKeys.includes(group.fingerprint);
                            return (
                                <Table.Tr key={group.fingerprint} onClick={() => onSelect(group)} style={{ cursor: 'pointer' }}>
                                    <Table.Td onClick={(e) => e.stopPropagation()}>
                                        <Checkbox
                                            size="xs"
                                            aria-label="Selecteer melding"
                                            checked={isSelected}
                                            disabled={done}
                                            onChange={() => toggleSelectOne(group.fingerprint)}
                                        />
                                    </Table.Td>
                                    <Table.Td maw={380}>
                                        <Stack gap={2}>
                                            <Group gap="xs" wrap="nowrap">
                                                <Badge size="xs" color={severityColor(sev)}>{severityLabel(sev)}</Badge>
                                                <Text size="sm" fw={600} truncate>{group.summary ?? group.action ?? 'Onbekende melding'}</Text>
                                            </Group>
                                            {group.resourceLabel && <Text size="xs" c="dimmed" truncate>{group.resourceLabel}</Text>}
                                        </Stack>
                                    </Table.Td>
                                    <Table.Td><Text size="xs" fw={600}>{resolveDomainLabel(group.domain)}</Text></Table.Td>
                                    <Table.Td><Badge color={group.count > 1 ? 'accent' : undefined}>{group.count}×</Badge></Table.Td>
                                    <Table.Td>
                                        <Stack gap={0}>
                                            <Text size="xs" c="dimmed">{formatDate(group.firstSeen, 'dd-MM-yyyy HH:mm')}</Text>
                                            <Text size="xs">{formatDate(group.lastSeen, 'dd-MM-yyyy HH:mm')}</Text>
                                        </Stack>
                                    </Table.Td>
                                    <Table.Td ta="center"><Badge color={status.color}>{status.label}</Badge></Table.Td>
                                    <Table.Td onClick={(e) => e.stopPropagation()}>
                                        <Group gap="xs" justify="flex-end" wrap="nowrap">
                                            {!done && !group.acknowledgedAt && (
                                                <Button type="button" size="compact-xs" loading={busyKey === group.fingerprint} onClick={() => { void acknowledge([group], group.fingerprint); }}>
                                                    Gezien
                                                </Button>
                                            )}
                                            {!done && (
                                                <Button type="button" size="compact-xs" color="success" onClick={() => setResolveModal({ kind: 'single', group })}>
                                                    Oplossen
                                                </Button>
                                            )}
                                        </Group>
                                    </Table.Td>
                                </Table.Tr>
                            );
                        })}
                        {groups.length === 0 && (
                            <Table.Tr>
                                <Table.Td colSpan={7}>
                                    <Text py="xl" ta="center" size="sm" c="dimmed" fs="italic">Geen meldingen — alles in orde.</Text>
                                </Table.Td>
                            </Table.Tr>
                        )}
                    </Table.Tbody>
                </Table>
            </Table.ScrollContainer>

            <Modal opened={resolveModal !== null} onClose={() => setResolveModal(null)} title={modalTitle}>
                <Stack gap="md">
                    <Text size="sm">{modalDescription}</Text>
                    <Textarea
                        label="Notitie (optioneel)"
                        placeholder="Wat was de oorzaak / wat is er gedaan?"
                        value={note}
                        onChange={(e) => setNote(e.currentTarget.value)}
                        autosize
                        minRows={3}
                        maxLength={2000}
                    />
                    <Group justify="flex-end">
                        <Button type="button" variant="subtle" onClick={() => setResolveModal(null)}>Annuleren</Button>
                        <Button type="button" color="success" loading={busyKey === 'modal'} onClick={() => { void submitResolve(); }}>Oplossen</Button>
                    </Group>
                </Stack>
            </Modal>
        </Paper>
    );
}
