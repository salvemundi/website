'use client';

import { AlertCircle } from 'lucide-react';
import { Center, Paper, SimpleGrid, Stack, Text } from '@mantine/core';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import ReisTableRow from './ReisTableRow';

interface ReisTableProps {
    tripId: number;
    filteredSignups: TripSignup[];
    actionStates: { status: Set<number>; delete: Set<number> };
    onStatusChange: (signup: TripSignup, status: string) => void;
    onDelete: (signup: TripSignup) => void;
    isBusTrip?: boolean;
}

export default function ReisTable({
    tripId,
    filteredSignups = [],
    actionStates = { status: new Set(), delete: new Set() },
    onStatusChange,
    onDelete,
    isBusTrip = false,
}: ReisTableProps) {
    return (
        <Stack gap="sm">
            {filteredSignups.length === 0 ? (
                <Paper withBorder p="xl">
                    <Center py="xl">
                        <Stack align="center" gap="sm">
                            <AlertCircle size={48} opacity={0.25} />
                            <Text size="xs" fw={600} c="dimmed">
                                Geen aanmeldingen gevonden
                            </Text>
                        </Stack>
                    </Center>
                </Paper>
            ) : (
                <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }} spacing="md">
                    {filteredSignups.map((signup) => (
                        <ReisTableRow
                            key={signup.id}
                            tripId={tripId}
                            signup={signup}
                            isStatusLoading={actionStates.status.has(signup.id)}
                            isDeleteLoading={actionStates.delete.has(signup.id)}
                            onStatusChange={onStatusChange}
                            onDelete={onDelete}
                            isBusTrip={isBusTrip}
                        />
                    ))}
                </SimpleGrid>
            )}
        </Stack>
    );
}
