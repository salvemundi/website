'use client';

import { Car, Edit, Lock, Trash2, Unlock, Users } from 'lucide-react';
import {
    ActionIcon,
    Badge,
    Card,
    Divider,
    Group,
    Paper,
    Select,
    Stack,
    Text,
    Title,
    Tooltip,
} from '@mantine/core';
import type { TripGroup, TripGroupType } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';

interface ReisGroupCardProps {
    group: TripGroup;
    members: TripSignup[];
    groupType: TripGroupType;
    isBusTrip: boolean;
    moveOptions: { value: string; label: string }[];
    assigningSignupId: number | null;
    togglingLockId: number | null;
    deletingGroupId: number | null;
    onEdit: (group: TripGroup) => void;
    onToggleLock: (group: TripGroup) => void;
    onDelete: (group: TripGroup) => void;
    onAssign: (signupId: number, targetGroupId: number | null) => void;
}

export default function ReisGroupCard({
    group,
    members,
    groupType,
    isBusTrip,
    moveOptions,
    assigningSignupId,
    togglingLockId,
    deletingGroupId,
    onEdit,
    onToggleLock,
    onDelete,
    onAssign,
}: ReisGroupCardProps) {
    const occupied = members.length;
    const isOverCapacity = occupied > group.capacity;
    const isFull = occupied === group.capacity;
    const capacityColor = isOverCapacity ? 'error' : isFull ? 'accent' : 'success';
    const driverCount = groupType === 'bus' && isBusTrip
        ? members.filter((m) => m.willing_to_drive).length
        : 0;

    return (
        <Card withBorder padding="lg">
            <Stack gap="md">
                <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                    <Stack gap={4}>
                        <Group gap="xs" wrap="wrap">
                            <Title order={3} size="h5" c="brand">
                                {group.name}
                            </Title>
                            <Badge color={capacityColor} leftSection={<Users size={12} />}>
                                {occupied} / {group.capacity}
                                {isOverCapacity ? ' (Overboekt)' : ''}
                            </Badge>
                            {group.is_locked && (
                                <Badge color="accent" variant="light" leftSection={<Lock size={12} />}>
                                    Op slot / Commissie
                                </Badge>
                            )}
                            {groupType === 'bus' && isBusTrip && (
                                <Badge
                                    color={driverCount > 0 ? 'success' : 'error'}
                                    variant="light"
                                    leftSection={<Car size={12} />}
                                >
                                    {driverCount} {driverCount === 1 ? 'chauffeur' : 'chauffeurs'}
                                </Badge>
                            )}
                        </Group>
                        {group.notes && (
                            <Text size="xs" c="dimmed">
                                {group.notes}
                            </Text>
                        )}
                    </Stack>

                    <Group gap={4} wrap="nowrap">
                        <Tooltip label={group.is_locked ? 'Ontgrendelen voor deelnemers' : 'Op slot zetten voor deelnemers'}>
                            <ActionIcon
                                type="button"
                                variant="subtle"
                                color={group.is_locked ? 'accent' : 'brand'}
                                loading={togglingLockId === group.id}
                                onClick={() => onToggleLock(group)}
                                aria-label={group.is_locked ? 'Ontgrendelen' : 'Vergrendelen'}
                            >
                                {group.is_locked ? <Unlock size={16} /> : <Lock size={16} />}
                            </ActionIcon>
                        </Tooltip>
                        <Tooltip label="Bewerken">
                            <ActionIcon
                                type="button"
                                variant="subtle"
                                onClick={() => onEdit(group)}
                                aria-label="Groep bewerken"
                            >
                                <Edit size={16} />
                            </ActionIcon>
                        </Tooltip>
                        <Tooltip label="Verwijderen">
                            <ActionIcon
                                type="button"
                                variant="subtle"
                                color="error"
                                loading={deletingGroupId === group.id}
                                onClick={() => onDelete(group)}
                                aria-label="Groep verwijderen"
                            >
                                <Trash2 size={16} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                </Group>

                <Divider />

                {members.length === 0 ? (
                    <Text size="sm" c="dimmed" fs="italic">
                        Nog geen deelnemers ingedeeld.
                    </Text>
                ) : (
                    <Stack gap="xs">
                        {members.map((member) => {
                            const fullName = `${member.first_name} ${member.last_name}`.trim();
                            return (
                                <Paper key={member.id} withBorder p="xs">
                                    <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                                        <Stack gap={2}>
                                            <Group gap="xs" wrap="wrap">
                                                <Text size="sm" fw={600}>
                                                    {fullName}
                                                </Text>
                                                {member.role === 'crew' && (
                                                    <Badge size="xs" color="brand" variant="light">
                                                        Crew
                                                    </Badge>
                                                )}
                                                {groupType === 'bus' && isBusTrip && member.willing_to_drive && (
                                                    <Badge size="xs" color="success" leftSection={<Car size={10} />}>
                                                        Chauffeur
                                                    </Badge>
                                                )}
                                                <Badge
                                                    size="xs"
                                                    color={member.deposit_paid ? 'success' : 'accent'}
                                                    variant="light"
                                                >
                                                    {member.deposit_paid ? 'Aanbetaald' : 'Niet aanbetaald'}
                                                </Badge>
                                            </Group>
                                            <Text size="xs" c="dimmed">
                                                {member.email}
                                            </Text>
                                        </Stack>

                                        <Select
                                            size="xs"
                                            w={{ base: '100%', sm: 190 }}
                                            value={String(group.id)}
                                            data={moveOptions}
                                            disabled={assigningSignupId === member.id}
                                            allowDeselect={false}
                                            aria-label={`Verplaats ${fullName}`}
                                            onChange={(val) => {
                                                if (val === null) return;
                                                const nextGroupId = val === 'unassigned' ? null : Number(val);
                                                if (nextGroupId === group.id) return;
                                                onAssign(member.id, nextGroupId);
                                            }}
                                        />
                                    </Group>
                                </Paper>
                            );
                        })}
                    </Stack>
                )}
            </Stack>
        </Card>
    );
}
