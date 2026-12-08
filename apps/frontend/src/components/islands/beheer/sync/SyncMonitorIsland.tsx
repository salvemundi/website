'use client';

import React, { useState, useEffect } from 'react';
import SyncLogs from '@/components/beheer/sync/SyncLogs';
import { Activity, AlertCircle, RefreshCw, Search } from 'lucide-react';
import {
    ActionIcon,
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Code,
    Divider,
    Group,
    Progress,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    ThemeIcon,
    Title,
    Tooltip,
} from '@mantine/core';
import { useSync } from './SyncContext';

interface FilterTabProps {
    active: boolean;
    label: string;
    count: number;
    onClick: () => void;
    color?: 'brand' | 'success' | 'accent' | 'error';
}

function FilterTab({ active, label, count, onClick, color = 'brand' }: FilterTabProps) {
    return (
        <Button
            type="button"
            fullWidth
            size="xs"
            variant={active ? 'filled' : 'default'}
            color={active ? color : undefined}
            onClick={onClick}
            justify="space-between"
            rightSection={
                <Badge
                    size="xs"
                    variant={active ? 'white' : 'light'}
                    color={color}
                >
                    {count}
                </Badge>
            }
        >
            {label}
        </Button>
    );
}

export default function SyncMonitorIsland() {
    const {
        status,
        connectionError,
        resultFilter,
        setResultFilter,
        searchQuery,
        setSearchQuery,
        lastUpdated,
        fetchStatus,
    } = useSync();

    const [mounted, setMounted] = useState(false);
    const [showStack, setShowStack] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    const handleManualRefresh = async () => {
        setIsRefreshing(true);
        try {
            await fetchStatus();
        } finally {
            setIsRefreshing(false);
        }
    };

    const progress = status.total > 0 ? Math.min(100, (status.processed / status.total) * 100) : 0;
    const allLoggedCount =
        status.errors.length +
        status.createdUsers.length +
        status.successfulUsers.length +
        status.warnings.length +
        status.missingData.length +
        status.excludedUsers.length;

    return (
        <Card p="lg" shadow="sm">
            <Stack gap="lg">
                <Group justify="space-between" align="center" wrap="nowrap">
                    <Group gap="md">
                        <ThemeIcon size="lg">
                            <Activity size={20} />
                        </ThemeIcon>
                        <Stack gap={2}>
                            <Title order={3} size="h4">
                                Sync Monitor
                            </Title>
                            {lastUpdated && mounted && (
                                <Text size="xs" c="dimmed">
                                    Laatste update: {lastUpdated.toLocaleTimeString('nl-NL')}
                                </Text>
                            )}
                        </Stack>
                    </Group>

                    <Tooltip label="Status verversen">
                        <ActionIcon
                            variant="default"
                            size="lg"
                            aria-label="Status verversen"
                            loading={isRefreshing}
                            onClick={() => { void handleManualRefresh(); }}
                        >
                            <RefreshCw size={16} />
                        </ActionIcon>
                    </Tooltip>
                </Group>

                {connectionError && (
                    <Alert
                        color="error"
                        icon={<AlertCircle size={18} />}
                        title="Verbindingsfout"
                    >
                        {connectionError}
                    </Alert>
                )}

                {status.fatalError && (
                    <Alert
                        color="error"
                        icon={<AlertCircle size={18} />}
                        title="Kritieke fout gedetecteerd"
                    >
                        <Stack gap="xs">
                            <Text size="xs">{status.fatalError.message}</Text>
                            {status.fatalError.stack && (
                                <>
                                    <Button
                                        type="button"
                                        color="error"
                                        variant="light"
                                        size="xs"
                                        w="fit-content"
                                        onClick={() => setShowStack(!showStack)}
                                    >
                                        {showStack ? 'Verberg technische details' : 'Toon technische details'}
                                    </Button>
                                    {showStack && <Code block>{status.fatalError.stack}</Code>}
                                </>
                            )}
                        </Stack>
                    </Alert>
                )}

                <Stack gap="xs">
                    <Group justify="space-between">
                        <Text size="xs" fw={600} c="dimmed">
                            Voortgang ({status.processed} / {status.total})
                        </Text>
                        <Text size="xs" fw={700} c="brand">
                            {Math.round(progress)}%
                        </Text>
                    </Group>
                    <Progress value={progress} size="md" animated={status.active} />
                </Stack>

                <SimpleGrid cols={{ base: 2, sm: 3, md: 4 }} spacing="xs">
                    <FilterTab
                        active={resultFilter === 'all'}
                        label="Alles"
                        count={allLoggedCount}
                        onClick={() => setResultFilter('all')}
                        color="brand"
                    />
                    <FilterTab
                        active={resultFilter === 'success'}
                        label="Bijgewerkt"
                        count={status.successCount}
                        onClick={() => setResultFilter('success')}
                        color="success"
                    />
                    <FilterTab
                        active={resultFilter === 'created'}
                        label="Nieuw"
                        count={status.createdCount}
                        onClick={() => setResultFilter('created')}
                        color="brand"
                    />
                    <FilterTab
                        active={resultFilter === 'warnings'}
                        label="Waarschuwingen"
                        count={status.warningCount}
                        onClick={() => setResultFilter('warnings')}
                        color="accent"
                    />
                    <FilterTab
                        active={resultFilter === 'missing'}
                        label="Missend"
                        count={status.missingDataCount}
                        onClick={() => setResultFilter('missing')}
                        color="brand"
                    />
                    <FilterTab
                        active={resultFilter === 'errors'}
                        label="Fouten"
                        count={status.errorCount}
                        onClick={() => setResultFilter('errors')}
                        color="error"
                    />
                    <FilterTab
                        active={resultFilter === 'excluded'}
                        label="Uitgesloten"
                        count={status.excludedCount}
                        onClick={() => setResultFilter('excluded')}
                        color="brand"
                    />
                </SimpleGrid>

                <TextInput
                    placeholder="Zoek op e-mailadres of melding..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.currentTarget.value)}
                    leftSection={<Search size={15} />}
                    size="xs"
                />

                <Divider />

                <Box mih={300}>
                    <SyncLogs
                        status={status}
                        resultFilter={resultFilter}
                        searchQuery={searchQuery}
                    />
                </Box>
            </Stack>
        </Card>
    );
}
