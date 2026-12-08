'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Badge,
    Box,
    Button,
    Code,
    Collapse,
    Divider,
    Drawer,
    Group,
    Loader,
    Paper,
    Stack,
    Table,
    Text,
    Title,
} from '@mantine/core';
import type { SystemLog } from '@salvemundi/validations';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import {
    envBadgeColor,
    formatDiffValue,
    outcomeLabel,
    resolveActor,
    resolveDomainLabel,
    resolveSeverity,
    resolveSummary,
    severityColor,
    severityLabel,
    streamLabel,
} from './log-ui';

interface LogDetailDrawerProps {
    opened?: boolean;
    log: SystemLog | null;
    onClose: () => void;
    correlations?: SystemLog[];
    loadingCorrelations?: boolean;
    onLoadCorrelations?: (log: SystemLog) => Promise<SystemLog[]>;
}

function MetaRow({ label, value }: { label: string; value: string | null | undefined }) {
    if (!value) return null;
    return (
        <Group gap="xs" wrap="nowrap" align="flex-start">
            <Text size="xs" fw={600} c="dimmed" w={140} style={{ flexShrink: 0 }}>{label}</Text>
            <Text size="xs" style={{ wordBreak: 'break-word' }}>{value}</Text>
        </Group>
    );
}

export default function LogDetailDrawer({
    opened,
    log,
    onClose,
    correlations,
    loadingCorrelations,
    onLoadCorrelations,
}: LogDetailDrawerProps) {
    const { showToast } = useBeheerToast();
    const [related, setRelated] = useState<SystemLog[]>([]);
    const [loadingRelated, setLoadingRelated] = useState(false);
    const [showRaw, setShowRaw] = useState(false);

    const logId = log?.id;
    const isOpened = opened ?? log !== null;

    useEffect(() => {
        setShowRaw(false);
        setRelated([]);
        if (!log || correlations !== undefined || !onLoadCorrelations) return;
        let cancelled = false;
        setLoadingRelated(true);
        void onLoadCorrelations(log).then((items) => {
            if (cancelled) return;
            setRelated(items.filter((r) => r.id !== logId));
            setLoadingRelated(false);
        }).catch(() => {
            if (!cancelled) setLoadingRelated(false);
        });
        return () => { cancelled = true; };
    }, [log, logId, correlations, onLoadCorrelations]);

    const displayedRelated = correlations !== undefined
        ? correlations.filter((r) => r.id !== logId)
        : related;
    const isLoadingRelated = loadingCorrelations ?? loadingRelated;

    const beforeMap = new Map<string, unknown>(Object.entries(log?.diff?.before ?? {}));
    const afterMap = new Map<string, unknown>(Object.entries(log?.diff?.after ?? {}));
    const diffKeys = Array.from(new Set([...beforeMap.keys(), ...afterMap.keys()]));
    const severity = log ? resolveSeverity(log) : 'info';
    const rawJson = log ? JSON.stringify({ metadata: log.metadata ?? null, payload: log.payload ?? null }, null, 2) : '';
    const environment = log?.environment ?? null;
    const impersonator = log?.impersonated_by_label || log?.impersonated_by_id;
    const resourceMeta = log ? [log.resource_type, log.resource_id].filter(Boolean).join(' / ') : '';
    const resolvedOutcome = log ? (outcomeLabel(log.outcome) ?? log.status) : null;

    return (
        <Drawer opened={isOpened} onClose={onClose} position="right" size="lg" title="Details" padding="lg">
            {log && (
                <Stack gap="md">
                    <Stack gap="xs">
                        <Title order={4}>{resolveSummary(log)}</Title>
                        <Group gap="xs" wrap="wrap">
                            <Badge color={severityColor(severity)}>{severityLabel(severity)}</Badge>
                            {log.stream && <Badge>{streamLabel(log.stream)}</Badge>}
                            <Badge>{resolveDomainLabel(log.domain)}</Badge>
                            {environment && <Badge color={envBadgeColor(environment)}>{environment}</Badge>}
                        </Group>
                        <Text size="xs" c="dimmed">{formatDate(log.created_at, 'dd-MM-yyyy HH:mm:ss')}</Text>
                    </Stack>

                    {impersonator && (
                        <Alert color="accent" title="Impersonatie actief">
                            <Text size="xs">
                                Uitgevoerd door <Text span fw={700}>{impersonator}</Text>
                                {log.resource_label ? (
                                    <> namens <Text span fw={700}>{log.resource_label}</Text></>
                                ) : null}.
                            </Text>
                        </Alert>
                    )}

                    <Paper withBorder p="md">
                        <Stack gap="xs">
                            <MetaRow label="Actie" value={log.action ?? log.type} />
                            <MetaRow label="Uitgevoerd door" value={resolveActor(log)} />
                            <MetaRow label="Onderwerp" value={log.resource_label} />
                            <MetaRow label="Type / ID" value={resourceMeta || null} />
                            <MetaRow label="Resultaat" value={resolvedOutcome} />
                            <MetaRow label="Omgeving" value={environment} />
                        </Stack>
                    </Paper>

                    {diffKeys.length > 0 && (
                        <Stack gap="xs">
                            <Title order={5}>Wijzigingen</Title>
                            <Table withTableBorder verticalSpacing="xs">
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>Veld</Table.Th>
                                        <Table.Th>Oud</Table.Th>
                                        <Table.Th>Nieuw</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {diffKeys.map((key) => (
                                        <Table.Tr key={key}>
                                            <Table.Td><Text size="xs" fw={600}>{key}</Text></Table.Td>
                                            <Table.Td><Text size="xs" c="error" style={{ wordBreak: 'break-word' }}>{formatDiffValue(beforeMap.get(key))}</Text></Table.Td>
                                            <Table.Td><Text size="xs" c="success" style={{ wordBreak: 'break-word' }}>{formatDiffValue(afterMap.get(key))}</Text></Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        </Stack>
                    )}

                    {log.resolved_at && (
                        <Alert color="success" title="Opgelost">
                            {formatDate(log.resolved_at, 'dd-MM-yyyy HH:mm')}{log.resolved_by ? ` door ${log.resolved_by}` : ''}
                            {log.resolution_note ? ` — ${log.resolution_note}` : ''}
                        </Alert>
                    )}

                    <Stack gap="xs">
                        <Title order={5}>Gerelateerde meldingen</Title>
                        {isLoadingRelated ? (
                            <Loader size="sm" />
                        ) : displayedRelated.length === 0 ? (
                            <Text size="xs" c="dimmed">Geen gerelateerde meldingen gevonden.</Text>
                        ) : (
                            <Stack gap={4}>
                                {displayedRelated.map((r) => (
                                    <Group key={r.id} gap="xs" wrap="nowrap">
                                        <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{formatDate(r.created_at, 'dd-MM HH:mm')}</Text>
                                        <Text size="xs" truncate>{resolveSummary(r)}</Text>
                                    </Group>
                                ))}
                            </Stack>
                        )}
                    </Stack>

                    <Divider />

                    <Group justify="space-between">
                        <Button type="button" size="xs" variant="subtle" onClick={() => setShowRaw((v) => !v)}>
                            {showRaw ? 'Verberg ruwe data' : 'Toon ruwe data'}
                        </Button>
                        <Button
                            type="button"
                            size="xs"
                            onClick={() => {
                                void navigator.clipboard.writeText(rawJson);
                                showToast('Gekopieerd naar klembord', 'success');
                            }}
                        >
                            Kopieer JSON
                        </Button>
                    </Group>
                    <Collapse expanded={showRaw}>
                        <Box>
                            <Code block style={{ maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                {rawJson}
                            </Code>
                        </Box>
                    </Collapse>
                </Stack>
            )}
        </Drawer>
    );
}
