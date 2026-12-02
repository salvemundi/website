'use client';

import React, { useState, useEffect } from 'react';
import { CheckCircle, AlertTriangle, X, Info, Users, UserPlus, ChevronDown, ChevronRight } from 'lucide-react';
import {
    Badge,
    Box,
    Button,
    Center,
    Code,
    Collapse,
    Divider,
    Group,
    Paper,
    ScrollArea,
    Stack,
    Text,
    ThemeIcon,
    UnstyledButton,
} from '@mantine/core';
import { type SyncChange, type SyncResultFilter, type SyncStatus } from '@/shared/types/sync';

type LogRowType = 'success' | 'created' | 'warning' | 'error' | 'missing' | 'excluded';

interface NormalizedLogEntry {
    key: string;
    email: string;
    type: LogRowType;
    message?: string;
    timestamp?: string;
    stack?: string;
    changes?: SyncChange[];
}

function getTypeIcon(type: LogRowType): React.ReactNode {
    switch (type) {
        case 'success':
            return <ThemeIcon color="success" size="md"><CheckCircle size={16} /></ThemeIcon>;
        case 'created':
            return <ThemeIcon color="brand" size="md"><UserPlus size={16} /></ThemeIcon>;
        case 'warning':
            return <ThemeIcon color="accent" size="md"><AlertTriangle size={16} /></ThemeIcon>;
        case 'error':
            return <ThemeIcon color="error" size="md"><X size={16} /></ThemeIcon>;
        case 'missing':
            return <ThemeIcon color="brand" size="md"><Info size={16} /></ThemeIcon>;
        case 'excluded':
            return <ThemeIcon size="md"><Users size={16} /></ThemeIcon>;
    }
}

function getBadgeMeta(type: LogRowType): { label: string; color?: string } {
    switch (type) {
        case 'success':
            return { label: 'Bijgewerkt', color: 'success' };
        case 'created':
            return { label: 'Nieuw', color: 'brand' };
        case 'warning':
            return { label: 'Waarschuwing', color: 'accent' };
        case 'error':
            return { label: 'Fout', color: 'error' };
        case 'missing':
            return { label: 'Missend', color: 'brand' };
        case 'excluded':
            return { label: 'Uitgesloten' };
    }
}

function formatChangeValue(value: unknown): string {
    if (value === null || value === undefined || value === '') return 'Leeg';
    if (typeof value === 'boolean') return value ? 'Ja' : 'Nee';
    return String(value);
}

interface ResultRowProps {
    entry: NormalizedLogEntry;
}

function ResultRow({ entry }: ResultRowProps) {
    const [isExpanded, setIsExpanded] = useState(false);
    const { email, message, type, timestamp, stack, changes } = entry;
    const hasDetails = Boolean(timestamp || stack || (changes && changes.length > 0));
    const badge = getBadgeMeta(type);

    const rowHeader = (
        <Group align="flex-start" justify="space-between" wrap="nowrap" gap="md" p="md" w="100%">
            <Group align="flex-start" gap="md" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                {getTypeIcon(type)}
                <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                    <Text size="sm" fw={600} style={{ wordBreak: 'break-all' }}>
                        {email}
                    </Text>
                    {message && (
                        <Text size="xs" c="dimmed">
                            {message}
                        </Text>
                    )}
                </Stack>
            </Group>
            <Group gap="xs" wrap="nowrap">
                <Badge
                    variant={badge.color ? 'light' : 'default'}
                    color={badge.color}
                    size="sm"
                >
                    {badge.label}
                </Badge>
                {hasDetails && (
                    <ChevronDown
                        size={16}
                        style={{
                            transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                            transition: 'transform 200ms ease',
                        }}
                    />
                )}
            </Group>
        </Group>
    );

    return (
        <Box>
            {hasDetails ? (
                <UnstyledButton type="button" w="100%" onClick={() => setIsExpanded(!isExpanded)}>
                    {rowHeader}
                </UnstyledButton>
            ) : (
                rowHeader
            )}

            {hasDetails && (
                <Collapse expanded={isExpanded}>
                    <Box px="lg" pb="md">
                        <Paper withBorder p="md">
                            <Stack gap="sm">
                                {timestamp && (
                                    <Group gap="xs">
                                        <Text size="xs" fw={600} c="dimmed">Tijdstip:</Text>
                                        <Text size="sm" fw={600}>{new Date(timestamp).toLocaleString('nl-NL')}</Text>
                                    </Group>
                                )}
                                {stack && (
                                    <Stack gap={4}>
                                        <Text size="xs" fw={600} c="dimmed">Stack trace:</Text>
                                        <Code block c="error">
                                            {stack}
                                        </Code>
                                    </Stack>
                                )}
                                {changes && changes.length > 0 && (
                                    <Stack gap="xs">
                                        <Text size="xs" fw={600} c="dimmed">Wijzigingen:</Text>
                                        <Stack gap="xs">
                                            {changes.map((change, idx) => (
                                                <Paper key={idx} withBorder p="xs">
                                                    <Text size="xs" fw={700}>{change.field}</Text>
                                                    <Group gap="xs" wrap="wrap">
                                                        <Text size="xs" c="dimmed" style={{ wordBreak: 'break-all' }}>
                                                            {formatChangeValue(change.old)}
                                                        </Text>
                                                        <ChevronRight size={12} opacity={0.5} />
                                                        <Text size="xs" fw={600} c="success" style={{ wordBreak: 'break-all' }}>
                                                            {formatChangeValue(change.new)}
                                                        </Text>
                                                    </Group>
                                                </Paper>
                                            ))}
                                        </Stack>
                                    </Stack>
                                )}
                            </Stack>
                        </Paper>
                    </Box>
                </Collapse>
            )}
            <Divider />
        </Box>
    );
}

interface SyncLogsProps {
    resultFilter: SyncResultFilter;
    searchQuery: string;
    status: SyncStatus;
}

export default function SyncLogs({ resultFilter, searchQuery, status }: SyncLogsProps) {
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 50;

    useEffect(() => {
        setCurrentPage(1);
    }, [resultFilter, searchQuery]);

    const entryMap = new Map<string, NormalizedLogEntry>();

    const addEntry = (entry: NormalizedLogEntry) => {
        entryMap.set(entry.key, entry);
    };

    if (resultFilter === 'all' || resultFilter === 'errors') {
        status.errors.forEach((e, i) => {
            addEntry({
                key: `error-${i}-${e.email}`,
                email: e.email,
                type: 'error',
                message: e.message,
                timestamp: e.timestamp,
                stack: e.stack,
            });
        });
    }

    if (resultFilter === 'all' || resultFilter === 'created') {
        status.createdUsers.forEach((u, i) => {
            addEntry({
                key: `created-${i}-${u.email}`,
                email: u.email,
                type: 'created',
                message: 'Nieuw lid aangemaakt',
                changes: u.changes,
            });
        });
    }

    if (resultFilter === 'all' || resultFilter === 'success') {
        status.successfulUsers.forEach((u, i) => {
            const changeCount = u.changes?.length ?? 0;
            addEntry({
                key: `success-${i}-${u.email}`,
                email: u.email,
                type: 'success',
                message: changeCount > 0 ? `${changeCount} ${changeCount === 1 ? 'wijziging' : 'wijzigingen'}` : undefined,
                changes: u.changes,
            });
        });
    }

    if (resultFilter === 'all' || resultFilter === 'warnings') {
        status.warnings.forEach((w, i) => {
            addEntry({
                key: `warning-${i}-${w.email}`,
                email: w.email,
                type: 'warning',
                message: w.message,
            });
        });
    }

    if (resultFilter === 'all' || resultFilter === 'missing') {
        status.missingData.forEach((m, i) => {
            addEntry({
                key: `missing-${i}-${m.email}`,
                email: m.email,
                type: 'missing',
                message: m.reason,
            });
        });
    }

    if (resultFilter === 'all' || resultFilter === 'excluded') {
        status.excludedUsers.forEach((u, i) => {
            addEntry({
                key: `excluded-${i}-${u.email}`,
                email: u.email,
                type: 'excluded',
            });
        });
    }

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const allEntries = Array.from(entryMap.values()).filter((entry) => {
        if (!normalizedSearch) return true;
        if (entry.email.toLowerCase().includes(normalizedSearch)) return true;
        if (entry.message?.toLowerCase().includes(normalizedSearch)) return true;
        if (entry.changes?.some(c => c.field.toLowerCase().includes(normalizedSearch))) return true;
        return false;
    });

    const totalItems = allEntries.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
    const safePage = Math.min(currentPage, totalPages);
    const startIndex = (safePage - 1) * itemsPerPage;
    const paginatedEntries = allEntries.slice(startIndex, startIndex + itemsPerPage);

    return (
        <Paper withBorder style={{ overflow: 'hidden' }}>
            <ScrollArea.Autosize mah={480}>
                {paginatedEntries.length === 0 ? (
                    <Center py={64}>
                        <Stack align="center" gap="sm">
                            <Users size={48} opacity={0.25} />
                            <Text size="sm" fw={600} c="dimmed" ta="center">
                                {normalizedSearch
                                    ? 'Geen resultaten gevonden voor je zoekopdracht.'
                                    : 'Geen resultaten gevonden voor dit filter.'}
                            </Text>
                        </Stack>
                    </Center>
                ) : (
                    <Stack gap={0}>
                        {paginatedEntries.map((entry) => (
                            <ResultRow key={entry.key} entry={entry} />
                        ))}
                    </Stack>
                )}
            </ScrollArea.Autosize>

            {totalPages > 1 && (
                <>
                    <Divider />
                    <Group justify="space-between" px="lg" py="md">
                        <Text size="xs" fw={600} c="dimmed">
                            Rij {startIndex + 1} t/m {Math.min(startIndex + itemsPerPage, totalItems)} van {totalItems}
                        </Text>
                        <Group gap="xs">
                            <Button
                                type="button"
                                size="xs"
                                variant="default"
                                disabled={safePage === 1}
                                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                            >
                                Vorige
                            </Button>
                            <Text size="xs" fw={700} px="xs">
                                {safePage} / {totalPages}
                            </Text>
                            <Button
                                type="button"
                                size="xs"
                                variant="default"
                                disabled={safePage === totalPages}
                                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                            >
                                Volgende
                            </Button>
                        </Group>
                    </Group>
                </>
            )}
        </Paper>
    );
}
