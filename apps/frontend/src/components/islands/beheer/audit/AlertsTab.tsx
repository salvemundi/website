'use client';

import { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import {
    ActionIcon,
    Badge,
    Button,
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
import type { AlertGroup, LogDomain, LogSeverity } from '@salvemundi/validations';
import {
    acknowledgeAlertAction,
    getAlertGroupsAction,
    resolveAlertAction,
} from '@/server/actions/infrastructure/audit.actions';
import { useAdminToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import { buildDomainOptions, resolveDomainLabel, SEVERITY_OPTIONS, severityColor, severityLabel } from './log-ui';

interface AlertsTabProps {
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

function groupStatus(group: AlertGroup): { label: string; color: string } {
    if (group.resolvedAt) return { label: 'Opgelost', color: 'success' };
    if (group.acknowledgedAt) return { label: 'Gezien', color: 'lightPurple' };
    return { label: 'Open', color: 'error' };
}

export default function AlertsTab({ initialGroups, initialOpenCount, availableDomains, onSelect, onChanged }: AlertsTabProps) {
    const { showToast } = useAdminToast();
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
    const [resolving, setResolving] = useState<AlertGroup | null>(null);
    const [note, setNote] = useState('');

    const load = async (next: Partial<AlertFilters> = {}) => {
        const filters: AlertFilters = { search, domain, severity, includeResolved, ...next };
        setSearch(filters.search);
        setDomain(filters.domain);
        setSeverity(filters.severity);
        setIncludeResolved(filters.includeResolved);
        setLoading(true);
        const res = await getAlertGroupsAction({
            includeResolved: filters.includeResolved,
            ...(filters.domain ? { domain: filters.domain } : {}),
            ...(filters.severity ? { severity: filters.severity } : {}),
            ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
        });
        if (res.success) {
            setGroups(res.data.groups);
            setOpenCount(res.data.openCount);
            onChanged(res.data.openCount);
        } else {
            showToast(res.error, 'error');
        }
        setLoading(false);
    };

    const acknowledge = async (group: AlertGroup) => {
        setBusyKey(group.fingerprint);
        const res = await acknowledgeAlertAction({ fingerprint: group.fingerprint });
        if (res.success) showToast('Melding gemarkeerd als gezien', 'success');
        else showToast(res.error, 'error');
        setBusyKey(null);
        await load();
    };

    const resolve = async () => {
        if (!resolving) return;
        setBusyKey(resolving.fingerprint);
        const res = await resolveAlertAction({
            fingerprint: resolving.fingerprint,
            resolution_note: note.trim() ? note.trim() : null,
        });
        if (res.success) showToast('Melding opgelost', 'success');
        else showToast(res.error, 'error');
        setBusyKey(null);
        setResolving(null);
        setNote('');
        await load();
    };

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
                <Tooltip label="Vernieuwen">
                    <ActionIcon type="button" size="lg" loading={loading} onClick={() => { void load(); }} aria-label="Vernieuwen">
                        <RefreshCw size={18} />
                    </ActionIcon>
                </Tooltip>
            </Group>

            <Divider />

            <Table.ScrollContainer minWidth={820}>
                <Table highlightOnHover verticalSpacing="md" horizontalSpacing="lg">
                    <Table.Thead>
                        <Table.Tr>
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
                            return (
                                <Table.Tr key={group.fingerprint} onClick={() => onSelect(group)} style={{ cursor: 'pointer' }}>
                                    <Table.Td maw={340}>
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
                                                <Button type="button" size="compact-xs" loading={busyKey === group.fingerprint} onClick={() => { void acknowledge(group); }}>
                                                    Gezien
                                                </Button>
                                            )}
                                            {!done && (
                                                <Button type="button" size="compact-xs" color="success" onClick={() => setResolving(group)}>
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
                                <Table.Td colSpan={6}>
                                    <Text py="xl" ta="center" size="sm" c="dimmed" fs="italic">Geen meldingen — alles in orde.</Text>
                                </Table.Td>
                            </Table.Tr>
                        )}
                    </Table.Tbody>
                </Table>
            </Table.ScrollContainer>

            <Modal opened={resolving !== null} onClose={() => setResolving(null)} title="Melding oplossen">
                <Stack gap="md">
                    <Text size="sm">{resolving?.summary ?? resolving?.action}</Text>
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
                        <Button type="button" variant="subtle" onClick={() => setResolving(null)}>Annuleren</Button>
                        <Button type="button" color="success" loading={busyKey !== null} onClick={() => { void resolve(); }}>Oplossen</Button>
                    </Group>
                </Stack>
            </Modal>
        </Paper>
    );
}
