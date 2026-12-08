'use client';

import { AreaChart, BarChart } from '@mantine/charts';
import { Badge, Group, Paper, SegmentedControl, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import type { LogEnvironmentFilter, LoggingStats } from '@salvemundi/validations';
import { formatDate } from '@/shared/lib/utils/date';
import { resolveDomainLabel } from './log-ui';

export type OverviewRange = '24h' | '7d' | '14d' | '30d';

interface LoggingStatsHeaderProps {
    stats: LoggingStats | null;
    range?: OverviewRange;
    onRangeChange?: (range: OverviewRange) => void;
    environment?: LogEnvironmentFilter;
    onEnvironmentChange?: (environment: LogEnvironmentFilter) => void;
}

const RANGE_OPTIONS: { value: OverviewRange; label: string }[] = [
    { value: '24h', label: '24u' },
    { value: '7d', label: '7d' },
    { value: '14d', label: '14d' },
    { value: '30d', label: '30d' },
];

const ENVIRONMENT_OPTIONS: { value: LogEnvironmentFilter; label: string }[] = [
    { value: 'prod', label: 'Productie' },
    { value: 'acc', label: 'Acceptatie' },
    { value: 'all', label: 'Alles' },
];

function getSyncBadge(status: LoggingStats['lastSyncStatus']): { label: string; color: string } {
    switch (status) {
        case 'success':
            return { label: 'Gezond', color: 'success' };
        case 'warning':
            return { label: 'Let op', color: 'accent' };
        case 'failed':
            return { label: 'Mislukt', color: 'error' };
        case 'unknown':
            return { label: 'Onbekend', color: 'lightPurple' };
    }
}

function getRangeLabel(range: OverviewRange): string {
    switch (range) {
        case '24h':
            return '24 uur';
        case '7d':
            return '7 dagen';
        case '14d':
            return '14 dagen';
        case '30d':
            return '30 dagen';
    }
}

export default function LoggingStatsHeader({
    stats,
    range = '14d',
    onRangeChange,
    environment = 'prod',
    onEnvironmentChange,
}: LoggingStatsHeaderProps) {
    if (!stats) {
        return (
            <Paper withBorder p="md">
                <Text size="sm" c="dimmed">Statistieken zijn momenteel niet beschikbaar.</Text>
            </Paper>
        );
    }

    const sync = getSyncBadge(stats.lastSyncStatus);
    const rangeLabel = getRangeLabel(range);
    const trendData = stats.trend.map((p) => ({
        label: formatDate(p.date, 'dd-MM'),
        Meldingen: p.alerts,
        Audit: p.audit,
        Health: p.health,
        Fouten: p.errors,
    }));
    const domainData = stats.domainBreakdown.map((d) => ({
        domein: resolveDomainLabel(d.domain),
        Events: d.count,
        Fouten: d.errorCount,
    }));

    return (
        <Stack gap="md">
            <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                    Overzicht ({rangeLabel})
                </Text>
                <Group gap="sm" wrap="wrap">
                    <SegmentedControl
                        size="xs"
                        value={environment}
                        onChange={(value): void => {
                            onEnvironmentChange?.(value as LogEnvironmentFilter);
                        }}
                        data={ENVIRONMENT_OPTIONS}
                        aria-label="Omgeving"
                    />
                    <SegmentedControl
                        size="xs"
                        value={range}
                        onChange={(value): void => {
                            onRangeChange?.(value as OverviewRange);
                        }}
                        data={RANGE_OPTIONS}
                        aria-label="Tijdsbereik"
                    />
                </Group>
            </Group>

            <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
                <Paper withBorder p="md">
                    <Stack gap={4}>
                        <Text size="xs" fw={600} c="dimmed" tt="uppercase">Open Alerts</Text>
                        <Text
                            size="xl"
                            fw={700}
                            lh={1}
                            c={stats.openAlertsCount > 0 ? 'error' : 'success'}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                            {stats.openAlertsCount}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {stats.criticalAlertsCount > 0 ? `${stats.criticalAlertsCount} kritiek` : 'Geen kritieke meldingen'}
                        </Text>
                    </Stack>
                </Paper>

                <Paper withBorder p="md">
                    <Stack gap={4}>
                        <Text size="xs" fw={600} c="dimmed" tt="uppercase">Beheeracties (24u)</Text>
                        <Text
                            size="xl"
                            fw={700}
                            lh={1}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                            {stats.beheerActions24h}
                        </Text>
                        <Text size="xs" c="dimmed">{stats.errors24h} fouten in 24 uur</Text>
                    </Stack>
                </Paper>

                <Paper withBorder p="md">
                    <Stack gap={4}>
                        <Text size="xs" fw={600} c="dimmed" tt="uppercase">Sync / Queue Health</Text>
                        <Group gap="xs">
                            <Badge color={sync.color}>{sync.label}</Badge>
                        </Group>
                        <Text size="xs" c="dimmed">
                            {stats.lastSyncAt ? `Laatste run ${formatDate(stats.lastSyncAt, 'dd-MM-yyyy HH:mm')}` : 'Nog geen run gelogd'}
                        </Text>
                    </Stack>
                </Paper>

                <Paper withBorder p="md">
                    <Stack gap={4}>
                        <Text size="xs" fw={600} c="dimmed" tt="uppercase">Open Aanmeldingen</Text>
                        <Text
                            size="xl"
                            fw={700}
                            lh={1}
                            c={stats.pendingSignupsCount > 0 ? 'accent' : undefined}
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                            {stats.pendingSignupsCount}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {stats.pendingSignupsCount > 0 ? 'Wacht op goedkeuring' : 'Alles verwerkt'}
                        </Text>
                    </Stack>
                </Paper>
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                <Paper withBorder p="md">
                    <Stack gap="sm">
                        <Title order={5}>Activiteit &amp; fouten ({rangeLabel})</Title>
                        <AreaChart
                            h={200}
                            data={trendData}
                            dataKey="label"
                            curveType="monotone"
                            withLegend
                            series={[
                                { name: 'Meldingen', color: 'error' },
                                { name: 'Audit', color: 'brand' },
                                { name: 'Health', color: 'success' },
                            ]}
                        />
                    </Stack>
                </Paper>
                <Paper withBorder p="md">
                    <Stack gap="sm">
                        <Title order={5}>Events per domein ({rangeLabel})</Title>
                        <BarChart
                            h={200}
                            data={domainData}
                            dataKey="domein"
                            withLegend
                            series={[
                                { name: 'Events', color: 'brand' },
                                { name: 'Fouten', color: 'error' },
                            ]}
                        />
                    </Stack>
                </Paper>
            </SimpleGrid>
        </Stack>
    );
}
