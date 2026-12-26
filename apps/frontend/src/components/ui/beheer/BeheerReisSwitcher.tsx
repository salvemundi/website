'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Archive, ChevronDown, ArrowLeft } from 'lucide-react';
import { Alert, Button, Group, Menu, Select, Text } from '@mantine/core';
import {
    partitionBeheerTrips,
    type BeheerTripSummary,
} from '@/lib/reis/trip-beheer.utils';

interface BeheerReisSwitcherProps {
    trips: readonly BeheerTripSummary[];
    activeTripId?: number | null;
    targetPath?: string;
}

function formatTripYear(trip: BeheerTripSummary): string {
    const raw = trip.start_date ?? trip.end_date;
    if (!raw) return '';
    const match = /^(\d{4})/.exec(raw.trim());
    return match ? ` (${match[1]})` : '';
}

export default function BeheerReisSwitcher({
    trips,
    activeTripId = null,
    targetPath,
}: BeheerReisSwitcherProps) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const { activeTrips, archivedTrips } = partitionBeheerTrips(trips);
    const isViewingArchived =
        activeTripId !== null && archivedTrips.some((t) => t.id === activeTripId);
    const resolvedTargetPath =
        targetPath ?? (pathname === '/beheer/reis/nieuw' ? '/beheer/reis/instellingen' : pathname);

    const handleSwitch = (newTripId: number) => {
        const params = new URLSearchParams(searchParams.toString());
        params.set('tripId', String(newTripId));
        router.push(`${resolvedTargetPath}?${params.toString()}`);
    };

    const showActiveSelect =
        activeTrips.length > 1 || (activeTripId === null && activeTrips.length > 0);

    if (!showActiveSelect && archivedTrips.length === 0) {
        return null;
    }

    const activeOptions = activeTrips.map((t) => ({
        value: String(t.id),
        label: t.name || 'Onbekende reis',
    }));

    return (
        <Group gap="xs" wrap="nowrap">
            {showActiveSelect && (
                <Select
                    value={activeTripId === null || isViewingArchived ? null : String(activeTripId)}
                    placeholder="Actieve reis"
                    onChange={(val) => {
                        if (val) handleSwitch(Number(val));
                    }}
                    data={activeOptions}
                    size="sm"
                    allowDeselect={false}
                    aria-label="Selecteer actieve reis"
                    w={{ base: '100%', sm: 'auto' }}
                    miw={{ sm: 180 }}
                />
            )}

            {archivedTrips.length > 0 && (
                <Menu position="bottom-end" withinPortal shadow="md">
                    <Menu.Target>
                        <Button
                            type="button"
                            size="sm"
                            variant={isViewingArchived ? 'light' : 'subtle'}
                            color={isViewingArchived ? 'accent' : undefined}
                            leftSection={<Archive size={14} />}
                            rightSection={<ChevronDown size={12} />}
                        >
                            Archief ({archivedTrips.length})
                        </Button>
                    </Menu.Target>

                    <Menu.Dropdown>
                        {isViewingArchived && activeTrips.length > 0 && (
                            <>
                                <Menu.Label>Actieve reis</Menu.Label>
                                {activeTrips.map((trip) => (
                                    <Menu.Item
                                        key={trip.id}
                                        fw={600}
                                        color="brand"
                                        onClick={() => handleSwitch(trip.id)}
                                    >
                                        {trip.name || 'Onbekende reis'}
                                    </Menu.Item>
                                ))}
                                <Menu.Divider />
                            </>
                        )}
                        <Menu.Label>Vorige reizen</Menu.Label>
                        {archivedTrips.map((trip) => {
                            const isSelected = activeTripId !== null && trip.id === activeTripId;
                            return (
                                <Menu.Item
                                    key={trip.id}
                                    fw={isSelected ? 700 : 500}
                                    color={isSelected ? 'accent' : undefined}
                                    onClick={() => handleSwitch(trip.id)}
                                >
                                    {(trip.name || 'Onbekende reis') + formatTripYear(trip)}
                                </Menu.Item>
                            );
                        })}
                    </Menu.Dropdown>
                </Menu>
            )}
        </Group>
    );
}

interface ArchivedTripBannerProps {
    trip: BeheerTripSummary;
    defaultActiveTrip: BeheerTripSummary | null;
}

export function ArchivedTripBanner({ trip, defaultActiveTrip }: ArchivedTripBannerProps) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const handleReturnToActive = () => {
        if (!defaultActiveTrip) return;
        const params = new URLSearchParams(searchParams.toString());
        params.set('tripId', String(defaultActiveTrip.id));
        router.push(`${pathname}?${params.toString()}`);
    };

    return (
        <Alert color="accent" icon={<Archive size={16} />} title="Gearchiveerde reis">
            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text size="sm">
                    Je bekijkt een vorige reis ({trip.name || 'Onbekende reis'}). Let op dat je niet per ongeluk in een oude reis werkt.
                </Text>
                {defaultActiveTrip && (
                    <Button
                        type="button"
                        size="xs"
                        variant="light"
                        color="brand"
                        leftSection={<ArrowLeft size={14} />}
                        onClick={handleReturnToActive}
                    >
                        Terug naar {defaultActiveTrip.name || 'actieve reis'}
                    </Button>
                )}
            </Group>
        </Alert>
    );
}
