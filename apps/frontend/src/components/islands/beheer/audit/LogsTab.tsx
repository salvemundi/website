'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Calendar, RefreshCw, Search } from 'lucide-react';
import {
    ActionIcon,
    Badge,
    Divider,
    Group,
    Pagination,
    Paper,
    Select,
    Stack,
    Table,
    Text,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import type { LogDomain, LogFilterInput, LogSeverity, LogStream, SystemLog } from '@salvemundi/validations';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import {
    buildDomainOptions,
    envBadgeColor,
    resolveActor,
    resolveDomainLabel,
    resolveSeverity,
    resolveSummary,
    SEVERITY_OPTIONS,
    severityColor,
    severityLabel,
} from './log-ui';

const PAGE_SIZE = 50;

export interface LogsTabFilters {
    search?: string;
    domain?: LogDomain | null;
    severity?: LogSeverity | null;
    actor?: string;
    from?: string;
    to?: string;
}

export type LoadLogsResult =
    | { success: true; data: { logs: SystemLog[]; totalCount: number } }
    | { success: false; error: string };

interface LogsTabProps {
    title?: string;
    stream?: LogStream;
    logs?: SystemLog[];
    totalCount?: number;
    page?: number;
    onPageChange?: (page: number) => void;
    filters?: LogsTabFilters;
    onFiltersChange?: (filters: LogsTabFilters) => void;
    onSelectLog?: (log: SystemLog) => void;
    initialLogs?: SystemLog[];
    initialTotal?: number;
    availableDomains?: string[];
    onSelect?: (log: SystemLog) => void;
    onLoadLogs?: (query: LogFilterInput) => Promise<LoadLogsResult>;
    actions?: ReactNode;
    showStreamBadge?: boolean;
}

interface Filters {
    search: string;
    domain: LogDomain | null;
    severity: LogSeverity | null;
    actor: string;
    from: string;
    to: string;
}

const EMPTY_FILTERS: Filters = { search: '', domain: null, severity: null, actor: '', from: '', to: '' };

function isValidDateRange(from: string, to: string): boolean {
    if (!from || !to) return true;
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return false;
    return fromMs <= toMs;
}

function toQuery(stream: LogStream | undefined, filters: Filters, offset: number): LogFilterInput {
    return {
        ...(stream ? { stream } : {}),
        ...(filters.domain ? { domain: filters.domain } : {}),
        ...(filters.severity ? { severity: filters.severity } : {}),
        ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
        ...(filters.actor.trim() ? { actor: filters.actor.trim() } : {}),
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
        limit: PAGE_SIZE,
        offset,
    };
}

export default function LogsTab({
    title = 'Logboek',
    stream,
    logs: controlledLogs,
    totalCount,
    page: controlledPage,
    onPageChange,
    filters: controlledFilters,
    onFiltersChange,
    onSelectLog,
    initialLogs,
    initialTotal = 0,
    availableDomains,
    onSelect,
    onLoadLogs,
    actions,
    showStreamBadge = false,
}: LogsTabProps) {
    const { showToast } = useBeheerToast();
    const isControlledLogs = controlledLogs !== undefined;
    const needsInitialLoad = !isControlledLogs && initialLogs === undefined && onLoadLogs !== undefined;

    const [internalLogs, setInternalLogs] = useState<SystemLog[]>(initialLogs ?? []);
    const [internalTotal, setInternalTotal] = useState<number>(initialTotal);
    const [internalPage, setInternalPage] = useState<number>(1);
    const [internalFilters, setInternalFilters] = useState<Filters>(EMPTY_FILTERS);
    const [searchText, setSearchText] = useState<string>('');
    const [actorText, setActorText] = useState<string>('');
    const [loading, setLoading] = useState<boolean>(needsInitialLoad);

    const activeLogs = isControlledLogs ? controlledLogs : internalLogs;
    const activeTotal = totalCount ?? internalTotal;
    const currentPage = controlledPage ?? internalPage;
    const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE));
    const handleSelect = onSelectLog ?? onSelect;

    const activeFilters: Filters = controlledFilters
        ? {
            search: controlledFilters.search ?? '',
            domain: controlledFilters.domain ?? null,
            severity: controlledFilters.severity ?? null,
            actor: controlledFilters.actor ?? '',
            from: controlledFilters.from ?? '',
            to: controlledFilters.to ?? '',
        }
        : internalFilters;

    const domainOptions = useMemo(
        () => buildDomainOptions([...(availableDomains ?? []), ...activeLogs.map((l) => l.domain)]),
        [availableDomains, activeLogs],
    );

    const load = async (merged: Filters, targetPage: number): Promise<void> => {
        if (!isValidDateRange(merged.from, merged.to)) {
            showToast('Begindatum (from) mag niet na einddatum (to) liggen.', 'error');
            return;
        }
        if (!onLoadLogs) return;
        setLoading(true);
        const offset = Math.max(0, (targetPage - 1) * PAGE_SIZE);
        const res = await onLoadLogs(toQuery(stream, merged, offset));
        if (res.success) {
            setInternalFilters(merged);
            setInternalPage(targetPage);
            setInternalLogs(res.data.logs);
            setInternalTotal(res.data.totalCount);
        } else {
            showToast(res.error, 'error');
        }
        setLoading(false);
    };

    const applyFilterChange = (next: Partial<Filters>, targetPage = 1): void => {
        const merged: Filters = {
            ...activeFilters,
            ...(controlledFilters ? {} : { search: searchText, actor: actorText }),
            ...next,
        };
        if (!isValidDateRange(merged.from, merged.to)) {
            showToast('Begindatum (from) mag niet na einddatum (to) liggen.', 'error');
            return;
        }
        if (onFiltersChange) {
            onFiltersChange({
                search: merged.search,
                domain: merged.domain,
                severity: merged.severity,
                actor: merged.actor,
                from: merged.from,
                to: merged.to,
            });
            return;
        }
        void load(merged, targetPage);
    };

    useEffect(() => {
        if (isControlledLogs || initialLogs !== undefined || !onLoadLogs) return;
        let cancelled = false;
        void onLoadLogs(toQuery(stream, EMPTY_FILTERS, 0)).then((res) => {
            if (cancelled) return;
            if (res.success) {
                setInternalLogs(res.data.logs);
                setInternalTotal(res.data.totalCount);
            }
            setLoading(false);
        });
        return () => { cancelled = true; };
    }, [isControlledLogs, initialLogs, onLoadLogs, stream]);

    const rangeEnd = Math.min(activeTotal, (currentPage - 1) * PAGE_SIZE + activeLogs.length);

    return (
        <Paper withBorder style={{ overflow: 'hidden' }}>
            <Group justify="space-between" align="flex-end" p="lg" wrap="wrap" gap="md">
                <Stack gap="sm">
                    <Title order={4}>{title}</Title>
                    <Group gap="sm" wrap="wrap">
                        <TextInput
                            size="xs"
                            placeholder="Zoeken..."
                            value={controlledFilters ? activeFilters.search : searchText}
                            onChange={(e): void => {
                                const val = e.currentTarget.value;
                                if (onFiltersChange) {
                                    applyFilterChange({ search: val });
                                } else {
                                    setSearchText(val);
                                }
                            }}
                            onKeyDown={(e): void => {
                                if (e.key === 'Enter') {
                                    applyFilterChange({ search: e.currentTarget.value });
                                }
                            }}
                            leftSection={<Search size={14} />}
                            w={{ base: 160, md: 220 }}
                        />
                        <Select
                            size="xs"
                            placeholder="Domein"
                            data={domainOptions}
                            value={activeFilters.domain}
                            onChange={(v): void => { applyFilterChange({ domain: v as LogDomain | null }); }}
                            clearable
                            w={150}
                        />
                        <Select
                            size="xs"
                            placeholder="Ernst"
                            data={SEVERITY_OPTIONS}
                            value={activeFilters.severity}
                            onChange={(v): void => { applyFilterChange({ severity: v as LogSeverity | null }); }}
                            clearable
                            w={150}
                        />
                        <TextInput
                            size="xs"
                            placeholder="Uitgevoerd door"
                            value={controlledFilters ? activeFilters.actor : actorText}
                            onChange={(e): void => {
                                const val = e.currentTarget.value;
                                if (onFiltersChange) {
                                    applyFilterChange({ actor: val });
                                } else {
                                    setActorText(val);
                                }
                            }}
                            onKeyDown={(e): void => {
                                if (e.key === 'Enter') {
                                    applyFilterChange({ actor: e.currentTarget.value });
                                }
                            }}
                            w={160}
                        />
                        <DatePickerInput
                            type="range"
                            size="xs"
                            allowSingleDateInRange
                            clearable
                            valueFormat="DD-MM-YYYY"
                            placeholder="Periode kiezen"
                            aria-label="Datumfilter"
                            leftSection={<Calendar size={14} />}
                            value={[activeFilters.from || null, activeFilters.to || null]}
                            onChange={([start, end]): void => {
                                if (start && !end) {
                                    applyFilterChange({ from: start, to: '' });
                                } else {
                                    applyFilterChange({ from: start ?? '', to: end ?? '' });
                                }
                            }}
                            w={{ base: 200, md: 230 }}
                        />
                    </Group>
                </Stack>

                <Group gap="xs">
                    {actions}
                    <Text size="xs" fw={600} c="dimmed">{rangeEnd} / {activeTotal}</Text>
                    <Tooltip label="Vernieuwen">
                        <ActionIcon
                            type="button"
                            size="lg"
                            loading={loading}
                            onClick={(): void => { applyFilterChange({}, currentPage); }}
                            aria-label="Vernieuwen"
                        >
                            <RefreshCw size={18} />
                        </ActionIcon>
                    </Tooltip>
                </Group>
            </Group>

            <Divider />

            <Table.ScrollContainer minWidth={820}>
                <Table highlightOnHover verticalSpacing="md" horizontalSpacing="lg">
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Datum</Table.Th>
                            <Table.Th>Gebeurtenis</Table.Th>
                            <Table.Th>Domein &amp; onderwerp</Table.Th>
                            <Table.Th>Uitgevoerd door</Table.Th>
                            <Table.Th ta="center">Resultaat</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {activeLogs.map((log) => {
                            const severity = resolveSeverity(log);
                            const environment = log.environment ?? null;
                            return (
                                <Table.Tr key={log.id} onClick={(): void => handleSelect?.(log)} style={{ cursor: 'pointer' }}>
                                    <Table.Td>
                                        <Text size="xs" c="dimmed" fw={500} style={{ whiteSpace: 'nowrap' }}>
                                            {formatDate(log.created_at, 'dd-MM-yyyy HH:mm')}
                                        </Text>
                                    </Table.Td>
                                    <Table.Td maw={360}>
                                        <Stack gap={2}>
                                            <Text size="sm" fw={600} truncate>{resolveSummary(log)}</Text>
                                            <Group gap={6} wrap="nowrap">
                                                <Text size="xs" c="dimmed" truncate>{log.action ?? log.type}</Text>
                                                {showStreamBadge && log.stream && <Badge size="xs">{log.stream}</Badge>}
                                                {environment && <Badge size="xs" color={envBadgeColor(environment)}>{environment}</Badge>}
                                            </Group>
                                        </Stack>
                                    </Table.Td>
                                    <Table.Td>
                                        <Stack gap={0}>
                                            <Text size="xs" fw={600}>{resolveDomainLabel(log.domain)}</Text>
                                            {log.resource_label && <Text size="xs" c="dimmed" maw={180} truncate>{log.resource_label}</Text>}
                                        </Stack>
                                    </Table.Td>
                                    <Table.Td>
                                        <Stack gap={2} align="flex-start">
                                            <Text size="xs" fw={600} c="dimmed">{resolveActor(log)}</Text>
                                            {log.impersonated_by_label && <Badge size="xs" color="accent">Impersonatie</Badge>}
                                        </Stack>
                                    </Table.Td>
                                    <Table.Td ta="center">
                                        <Badge color={severityColor(severity)}>{severityLabel(severity)}</Badge>
                                    </Table.Td>
                                </Table.Tr>
                            );
                        })}
                        {activeLogs.length === 0 && !loading && (
                            <Table.Tr>
                                <Table.Td colSpan={5}>
                                    <Text py="xl" ta="center" size="sm" c="dimmed" fs="italic">Geen logboekvermeldingen gevonden.</Text>
                                </Table.Td>
                            </Table.Tr>
                        )}
                    </Table.Tbody>
                </Table>
            </Table.ScrollContainer>

            {totalPages > 1 && (
                <>
                    <Divider />
                    <Group justify="center" p="md">
                        <Pagination
                            size="sm"
                            value={currentPage}
                            total={totalPages}
                            onChange={(nextPage): void => {
                                if (onPageChange) {
                                    onPageChange(nextPage);
                                } else {
                                    void load({
                                        ...activeFilters,
                                        search: searchText,
                                        actor: actorText,
                                    }, nextPage);
                                }
                            }}
                        />
                    </Group>
                </>
            )}
        </Paper>
    );
}
