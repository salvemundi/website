'use client';

import { BedDouble, Bus, Lock } from 'lucide-react';
import { Badge, Group, Paper, SimpleGrid, Stack, Text, ThemeIcon } from '@mantine/core';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';

interface AssignedGroupsSummaryProps {
    groupsData: ParticipantTripGroupsData;
}

export function AssignedGroupsSummary({ groupsData }: AssignedGroupsSummaryProps) {
    const { currentRoom, currentBus, isBusTrip } = groupsData;

    return (
        <SimpleGrid cols={{ base: 1, sm: isBusTrip ? 2 : 1 }} spacing="sm">
            <Paper p="md" withBorder>
                <Group gap="sm" align="flex-start" wrap="nowrap">
                    <ThemeIcon size="md" variant="light" color="brand">
                        <BedDouble size={18} />
                    </ThemeIcon>
                    <Stack gap={4}>
                        <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                            Kamer
                        </Text>
                        <Text fw={600} size="sm">
                            {currentRoom ? currentRoom.name : 'Nog niet gekozen'}
                        </Text>
                        {currentRoom?.notes && (
                            <Text size="xs" c="dimmed">
                                {currentRoom.notes}
                            </Text>
                        )}
                        {currentRoom?.isLocked && (
                            <Badge size="xs" color="accent" leftSection={<Lock size={10} />}>
                                Vastgezet door de commissie
                            </Badge>
                        )}
                    </Stack>
                </Group>
            </Paper>

            {isBusTrip && (
                <Paper p="md" withBorder>
                    <Group gap="sm" align="flex-start" wrap="nowrap">
                        <ThemeIcon size="md" variant="light" color="brand">
                            <Bus size={18} />
                        </ThemeIcon>
                        <Stack gap={4}>
                            <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                                Bus
                            </Text>
                            <Text fw={600} size="sm">
                                {currentBus ? currentBus.name : 'Nog niet gekozen'}
                            </Text>
                            {currentBus?.notes && (
                                <Text size="xs" c="dimmed">
                                    {currentBus.notes}
                                </Text>
                            )}
                            {currentBus?.isLocked && (
                                <Badge size="xs" color="accent" leftSection={<Lock size={10} />}>
                                    Vastgezet door de commissie
                                </Badge>
                            )}
                        </Stack>
                    </Group>
                </Paper>
            )}
        </SimpleGrid>
    );
}
