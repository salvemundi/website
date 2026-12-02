'use client';

import React from 'react';
import Link from '@/components/ui/Link';
import { ChevronLeft } from 'lucide-react';
import { Badge, Button, Divider, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { useSync } from './SyncContext';
import { getSyncStateColor, getSyncStateLabel } from '@/shared/types/sync';

export default function SyncHeaderIsland() {
    const { status } = useSync();

    const issuesCount = status.errorCount + status.warningCount + status.missingDataCount;
    const stateLabel = getSyncStateLabel(status.status);
    const stateColor = getSyncStateColor(status.status);

    return (
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
            <Group gap="md" wrap="wrap" align="center">
                <Button
                    component={Link}
                    href="/beheer"
                    size="sm"
                    variant="default"
                    leftSection={<ChevronLeft size={16} />}
                >
                    Terug
                </Button>
                <Title order={1} size="h2" c="brand">
                    Azure Sync
                </Title>
            </Group>

            <Paper withBorder px="md" py="xs">
                <Group gap="md" wrap="nowrap">
                    <Stack gap={4} align="center" px={4}>
                        <Text size="xs" c="dimmed" fw={600} lh={1}>
                            Status
                        </Text>
                        <Badge size="sm" variant={stateColor ? 'light' : 'default'} color={stateColor}>
                            {stateLabel}
                        </Badge>
                    </Stack>
                    <Divider orientation="vertical" />
                    <Stack gap={4} align="center" px={4}>
                        <Text size="xs" c="dimmed" fw={600} lh={1}>
                            Bijgewerkt
                        </Text>
                        <Text size="sm" fw={700} lh={1}>
                            {status.successCount}
                        </Text>
                    </Stack>
                    <Divider orientation="vertical" />
                    <Stack gap={4} align="center" px={4}>
                        <Text size="xs" c="dimmed" fw={600} lh={1}>
                            Nieuw
                        </Text>
                        <Text size="sm" fw={700} lh={1}>
                            {status.createdCount}
                        </Text>
                    </Stack>
                    <Divider orientation="vertical" />
                    <Stack gap={4} align="center" px={4}>
                        <Text size="xs" c="dimmed" fw={600} lh={1}>
                            Aandacht
                        </Text>
                        <Text size="sm" fw={700} lh={1} c={issuesCount > 0 ? 'error' : undefined}>
                            {issuesCount}
                        </Text>
                    </Stack>
                </Group>
            </Paper>
        </Group>
    );
}
