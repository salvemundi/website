'use client';

import { useState } from 'react';
import { AlertCircle, BedDouble, Bus, Check, CheckCircle2, Lock, Users } from 'lucide-react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Divider,
    Group,
    Paper,
    Progress,
    SimpleGrid,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import type { TripGroupType } from '@salvemundi/validations/schema/beheer-trip.zod';
import type {
    ParticipantTripGroupDto,
    ParticipantTripGroupsData,
} from '@/server/internal/reis/reis-participant-groups';
import { selectParticipantTripGroupAction } from '@/server/actions/events/reis/reis-groups.actions';

interface GroupSelectorProps {
    signupId: number;
    token?: string;
    initialData: ParticipantTripGroupsData;
    onDataChange?: (data: ParticipantTripGroupsData) => void;
    readOnly?: boolean;
}

interface GroupSectionProps {
    type: TripGroupType;
    title: string;
    description: string;
    groups: ParticipantTripGroupDto[];
    currentGroupId: number | null;
    lockedByCommittee: boolean;
    showGroupMembers: boolean;
    allowSelection: boolean;
    savingType: TripGroupType | null;
    onSelect: (type: TripGroupType, groupId: number | null) => void;
}

function GroupSection({
    type,
    title,
    description,
    groups,
    currentGroupId,
    lockedByCommittee,
    showGroupMembers,
    allowSelection,
    savingType,
    onSelect,
}: GroupSectionProps) {
    const isBusy = savingType === type;
    const icon = type === 'room' ? <BedDouble size={22} /> : <Bus size={22} />;
    const lockedGroup = lockedByCommittee ? groups.find((g) => g.isCurrent && g.isLocked) ?? null : null;

    return (
        <Stack gap="md">
            <Group gap="sm" align="center">
                <ThemeIcon size="lg" variant="light" color="brand">
                    {icon}
                </ThemeIcon>
                <Stack gap={2}>
                    <Title order={3} size="h4">
                        {title}
                    </Title>
                    <Text size="sm" c="dimmed">
                        {description}
                    </Text>
                </Stack>
            </Group>

            {lockedGroup ? (
                <Card
                    padding="lg"
                    withBorder
                    style={{
                        borderColor: 'var(--mantine-color-brand-filled)',
                        backgroundColor: 'var(--surface-subtle)',
                    }}
                >
                    <Stack gap="sm">
                        <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                            <Stack gap={2}>
                                <Group gap="xs">
                                    <Text fw={700} size="lg">
                                        {lockedGroup.name}
                                    </Text>
                                    <Badge color="accent" leftSection={<Lock size={12} />}>
                                        Vastgezet door de commissie
                                    </Badge>
                                </Group>
                                {lockedGroup.notes && (
                                    <Text size="sm" c="dimmed">
                                        {lockedGroup.notes}
                                    </Text>
                                )}
                            </Stack>
                            <Badge variant="light" color="brand">
                                {lockedGroup.occupiedCount} / {lockedGroup.capacity} plekken bezet
                            </Badge>
                        </Group>

                        <Text size="xs" c="dimmed">
                            De reiscommissie heeft je ingedeeld in deze {type === 'room' ? 'kamer' : 'bus'}. Je kunt deze indeling niet zelf wijzigen.
                        </Text>

                        {showGroupMembers && (
                            <Stack gap={6}>
                                <Group gap={6}>
                                    <Users size={14} />
                                    <Text size="xs" fw={600} c="dimmed">
                                        Groepsleden
                                    </Text>
                                </Group>
                                {lockedGroup.members.length > 0 ? (
                                    <Group gap="xs">
                                        {lockedGroup.members.map((memberName, idx) => (
                                            <Badge key={`${lockedGroup.id}-member-${idx}`} variant="light" color="brand">
                                                {memberName}
                                            </Badge>
                                        ))}
                                    </Group>
                                ) : (
                                    <Text size="xs" c="dimmed" fs="italic">
                                        Nog geen andere deelnemers zichtbaar.
                                    </Text>
                                )}
                            </Stack>
                        )}
                    </Stack>
                </Card>
            ) : (
                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                    {allowSelection && (
                        <Paper
                            p="lg"
                            withBorder
                            style={{
                                borderColor:
                                    currentGroupId === null
                                        ? 'var(--mantine-color-brand-filled)'
                                        : 'var(--surface-subtle-border)',
                                borderWidth: currentGroupId === null ? 2 : 1,
                                backgroundColor:
                                    currentGroupId === null ? 'var(--surface-subtle)' : undefined,
                            }}
                        >
                            <Stack gap="md" h="100%" justify="space-between">
                                <Stack gap={4}>
                                    <Group justify="space-between" align="center" gap="xs">
                                        <Text fw={700}>Geen voorkeur / deel mij maar in</Text>
                                        {currentGroupId === null && (
                                            <Badge color="success" leftSection={<Check size={12} />}>
                                                Gekozen
                                            </Badge>
                                        )}
                                    </Group>
                                    <Text size="sm" c="dimmed">
                                        Laat de reiscommissie je later indelen in een beschikbare {type === 'room' ? 'kamer' : 'bus'}.
                                    </Text>
                                </Stack>

                                <Button
                                    type="button"
                                    variant={currentGroupId === null ? 'filled' : 'light'}
                                    color={currentGroupId === null ? 'success' : 'brand'}
                                    disabled={isBusy || currentGroupId === null}
                                    loading={isBusy && currentGroupId !== null}
                                    onClick={() => onSelect(type, null)}
                                    fullWidth
                                >
                                    {currentGroupId === null ? 'Huidige keuze' : 'Geen voorkeur kiezen'}
                                </Button>
                            </Stack>
                        </Paper>
                    )}

                    {groups.map((group) => {
                        const isFull = !group.isCurrent && group.occupiedCount >= group.capacity;
                        const fillPercent = Math.min(100, Math.round((group.occupiedCount / Math.max(1, group.capacity)) * 100));

                        return (
                            <Paper
                                key={group.id}
                                p="lg"
                                withBorder
                                style={{
                                    borderColor: group.isCurrent
                                        ? 'var(--mantine-color-brand-filled)'
                                        : 'var(--surface-subtle-border)',
                                    borderWidth: group.isCurrent ? 2 : 1,
                                    opacity: isFull ? 0.72 : 1,
                                    backgroundColor: group.isCurrent ? 'var(--surface-subtle)' : undefined,
                                }}
                            >
                                <Stack gap="md" h="100%" justify="space-between">
                                    <Stack gap="sm">
                                        <Group justify="space-between" align="flex-start" gap="xs" wrap="wrap">
                                            <Stack gap={2}>
                                                <Text fw={700} size="md">
                                                    {group.name}
                                                </Text>
                                                {group.notes && (
                                                    <Text size="sm" c="dimmed">
                                                        {group.notes}
                                                    </Text>
                                                )}
                                            </Stack>
                                            {group.isCurrent ? (
                                                <Badge color="success" leftSection={<Check size={12} />}>
                                                    Gekozen
                                                </Badge>
                                            ) : isFull ? (
                                                <Badge color="error">Vol</Badge>
                                            ) : (
                                                <Badge variant="light" color="brand">
                                                    Beschikbaar
                                                </Badge>
                                            )}
                                        </Group>

                                        <Stack gap={4}>
                                            <Group justify="space-between" gap="xs">
                                                <Text size="xs" fw={600} c="dimmed">
                                                    Bezetting
                                                </Text>
                                                <Text size="xs" fw={700} c={isFull ? 'error' : 'brand'}>
                                                    {group.occupiedCount} / {group.capacity} plekken bezet
                                                </Text>
                                            </Group>
                                            <Progress
                                                value={fillPercent}
                                                color={isFull ? 'error' : group.isCurrent ? 'success' : 'brand'}
                                                size="sm"
                                            />
                                        </Stack>

                                        {showGroupMembers && (
                                            <Stack gap={6}>
                                                <Group gap={6}>
                                                    <Users size={14} />
                                                    <Text size="xs" fw={600} c="dimmed">
                                                        {type === 'room' ? 'Kamergenoten' : 'Busgenoten'}
                                                    </Text>
                                                </Group>
                                                {group.members.length > 0 ? (
                                                    <Group gap="xs">
                                                        {group.members.map((memberName, idx) => (
                                                            <Badge key={`${group.id}-member-${idx}`} variant="light" color="brand">
                                                                {memberName}
                                                            </Badge>
                                                        ))}
                                                    </Group>
                                                ) : (
                                                    <Text size="xs" c="dimmed" fs="italic">
                                                        Nog niemand ingedeeld
                                                    </Text>
                                                )}
                                            </Stack>
                                        )}
                                    </Stack>

                                    {allowSelection && (
                                        <Button
                                            type="button"
                                            variant={group.isCurrent ? 'filled' : 'light'}
                                            color={group.isCurrent ? 'success' : 'brand'}
                                            disabled={isBusy || isFull || group.isCurrent}
                                            loading={isBusy && !group.isCurrent}
                                            onClick={() => onSelect(type, group.id)}
                                            fullWidth
                                        >
                                            {group.isCurrent
                                                ? 'Huidige keuze'
                                                : isFull
                                                    ? 'Vol'
                                                    : `Kies deze ${type === 'room' ? 'kamer' : 'bus'}`}
                                        </Button>
                                    )}
                                </Stack>
                            </Paper>
                        );
                    })}
                </SimpleGrid>
            )}
        </Stack>
    );
}

export function GroupSelector({
    signupId,
    token,
    initialData,
    onDataChange,
    readOnly = false,
}: GroupSelectorProps) {
    const [data, setData] = useState<ParticipantTripGroupsData>(initialData);
    const [savingType, setSavingType] = useState<TripGroupType | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const allowSelection = !readOnly && data.allowGroupSelection;

    const handleSelect = async (type: TripGroupType, groupId: number | null) => {
        if (!allowSelection) return;

        setSavingType(type);
        setErrorMessage(null);
        setSuccessMessage(null);

        try {
            const res = await selectParticipantTripGroupAction({
                signupId,
                type,
                groupId,
                token,
            });

            if (res.data) {
                setData(res.data);
                onDataChange?.(res.data);
            }

            if (!res.success) {
                setErrorMessage(res.error);
                return;
            }

            const label = type === 'room' ? 'Kamerkeuze' : 'Buskeuze';
            setSuccessMessage(
                groupId === null
                    ? `${label} opgeslagen: geen voorkeur.`
                    : `${label} opgeslagen.`
            );
        } catch {
            setErrorMessage('Opslaan van je keuze is mislukt. Probeer het opnieuw.');
        } finally {
            setSavingType(null);
        }
    };

    const hasRooms = data.rooms.length > 0;
    const hasBuses = data.isBusTrip && data.buses.length > 0;

    return (
        <Stack gap="xl">
            {errorMessage && (
                <Alert color="error" icon={<AlertCircle size={18} />}>
                    {errorMessage}
                </Alert>
            )}

            {successMessage && (
                <Alert color="success" icon={<CheckCircle2 size={18} />}>
                    {successMessage}
                </Alert>
            )}

            {hasRooms && (
                <GroupSection
                    type="room"
                    title="Kamerindeling"
                    description="Kies optioneel een hostel- of hotelkamer, of kies 'Geen voorkeur'."
                    groups={data.rooms}
                    currentGroupId={data.currentRoomId}
                    lockedByCommittee={data.roomLockedByCommittee}
                    showGroupMembers={data.showGroupMembers}
                    allowSelection={allowSelection}
                    savingType={savingType}
                    onSelect={(type, groupId) => {
                        void handleSelect(type, groupId);
                    }}
                />
            )}

            {hasRooms && hasBuses && <Divider />}

            {hasBuses && (
                <GroupSection
                    type="bus"
                    title="Busindeling"
                    description="Kies optioneel in welke bus je wilt meereizen, of kies 'Geen voorkeur'."
                    groups={data.buses}
                    currentGroupId={data.currentBusId}
                    lockedByCommittee={data.busLockedByCommittee}
                    showGroupMembers={data.showGroupMembers}
                    allowSelection={allowSelection}
                    savingType={savingType}
                    onSelect={(type, groupId) => {
                        void handleSelect(type, groupId);
                    }}
                />
            )}
        </Stack>
    );
}
