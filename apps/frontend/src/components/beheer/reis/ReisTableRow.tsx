'use client';

import { useRouter } from 'next/navigation';
import Link from '@/components/ui/Link';
import {
    Edit,
    Trash,
    ChevronDown,
    Bus,
    Briefcase,
    CheckCircle2,
    Clock,
    XCircle,
    List,
} from 'lucide-react';
import {
    ActionIcon,
    Badge,
    Button,
    Card,
    Divider,
    Group,
    Loader,
    Menu,
    Stack,
    Text,
} from '@mantine/core';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import {
    buildBeheerReisHref,
    getPaymentStatus,
    TRIP_SIGNUP_STATUS_OPTIONS,
} from '@/lib/reis/trip-beheer.utils';

interface ReisTableRowProps {
    tripId: number;
    signup: TripSignup;
    isStatusLoading: boolean;
    isDeleteLoading: boolean;
    onStatusChange: (signup: TripSignup, status: string) => void;
    onDelete: (signup: TripSignup) => void;
    isBusTrip?: boolean;
}

function renderStatusIcon(status: string, size: number) {
    switch (status) {
        case 'confirmed':
            return <CheckCircle2 size={size} />;
        case 'waitlist':
            return <List size={size} />;
        case 'cancelled':
            return <XCircle size={size} />;
        default:
            return <Clock size={size} />;
    }
}

export default function ReisTableRow({
    tripId,
    signup,
    isStatusLoading,
    isDeleteLoading,
    onStatusChange,
    onDelete,
    isBusTrip = false,
}: ReisTableRowProps) {
    const router = useRouter();
    const detailHref = buildBeheerReisHref(`/beheer/reis/deelnemer/${signup.id}`, tripId);
    const paymentStatus = getPaymentStatus(signup);

    return (
        <Card
            withBorder
            padding="md"
            h="100%"
            onClick={() => router.push(detailHref)}
            style={{
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
            }}
        >
            <Stack gap="sm" style={{ flex: 1 }}>
                <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                        <Text size="xs" fw={600} c="accent">
                            {signup.role === 'crew' ? 'Crew' : 'Deelnemer'}
                        </Text>
                        <Text size="lg" fw={600} lh={1.3} lineClamp={2} mih={44}>
                            {signup.first_name} {signup.last_name}
                        </Text>
                    </Stack>

                    <Group gap={4} wrap="nowrap">
                        <ActionIcon
                            component={Link}
                            href={detailHref}
                            size="md"
                            onClick={(e) => e.stopPropagation()}
                            title="Details & bewerken"
                            aria-label="Details & bewerken"
                        >
                            <Edit size={15} />
                        </ActionIcon>
                        <ActionIcon
                            type="button"
                            color="error"
                            size="md"
                            disabled={isDeleteLoading}
                            loading={isDeleteLoading}
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete(signup);
                            }}
                            title="Verwijderen"
                            aria-label="Verwijderen"
                        >
                            <Trash size={15} />
                        </ActionIcon>
                    </Group>
                </Group>

                <Stack gap={4}>
                    <Text size="xs" c="dimmed" truncate="end">
                        {signup.email}
                    </Text>
                    <Group justify="space-between" wrap="wrap" gap="xs">
                        <Text size="xs" fw={600} c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {signup.date_of_birth
                                ? new Intl.DateTimeFormat('nl-NL', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                  }).format(new Date(signup.date_of_birth))
                                : '-'}
                        </Text>

                        <Group gap="xs">
                            {isBusTrip && signup.willing_to_drive && (
                                <Badge color="success" size="xs" leftSection={<Bus size={10} />}>
                                    Chauffeur
                                </Badge>
                            )}
                            {!isBusTrip && signup.extra_luggage && (
                                <Badge size="xs" leftSection={<Briefcase size={10} />}>
                                    +1 Koffer
                                </Badge>
                            )}
                        </Group>
                    </Group>
                </Stack>

                <Divider mt="auto" />

                <Group justify="space-between" wrap="wrap" gap="xs">
                    {isStatusLoading ? (
                        <Loader size="xs" />
                    ) : (
                        <StatusDropdown
                            currentStatus={signup.status}
                            onChange={(val) => onStatusChange(signup, val)}
                        />
                    )}

                    <Badge color={paymentStatus.color} size="sm">
                        {paymentStatus.label}
                    </Badge>
                </Group>
            </Stack>
        </Card>
    );
}

function StatusDropdown({
    currentStatus,
    onChange,
}: {
    currentStatus: string;
    onChange: (val: string) => void;
}) {
    const current =
        TRIP_SIGNUP_STATUS_OPTIONS.find((s) => s.value === currentStatus) ??
        TRIP_SIGNUP_STATUS_OPTIONS[0];

    return (
        <Menu position="top-start" withinPortal shadow="md">
            <Menu.Target>
                <Button
                    type="button"
                    size="compact-xs"
                    color={current.color}
                    onClick={(e) => e.stopPropagation()}
                    leftSection={renderStatusIcon(current.value, 12)}
                    rightSection={<ChevronDown size={12} />}
                >
                    {current.label}
                </Button>
            </Menu.Target>

            <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
                {TRIP_SIGNUP_STATUS_OPTIONS.map((s) => {
                    const isSelected = currentStatus === s.value;
                    return (
                        <Menu.Item
                            key={s.value}
                            leftSection={renderStatusIcon(s.value, 14)}
                            color={isSelected ? s.color : undefined}
                            fw={isSelected ? 700 : 500}
                            onClick={() => onChange(s.value)}
                        >
                            {s.label}
                        </Menu.Item>
                    );
                })}
            </Menu.Dropdown>
        </Menu>
    );
}
