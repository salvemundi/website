'use client';

import { useEffect, useMemo, useState } from 'react';
import { BedDouble, Bus, Car, Download, Mail, Plus, Users } from 'lucide-react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Container,
    Divider,
    Group,
    Paper,
    Select,
    SimpleGrid,
    Stack,
    Tabs,
    Text,
    Title,
} from '@mantine/core';
import type { Trip, TripGroup, TripGroupType, TripSignup } from '@salvemundi/validations';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ConfirmModal } from '@/shared/ui/ConfirmModal';
import BeheerReisSwitcher, { ArchivedTripBanner } from '@/components/ui/beheer/BeheerReisSwitcher';
import { buildBeheerReisHref, type BeheerTripSummary } from '@/lib/reis/trip-beheer.utils';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { useGuardAccess } from '@/components/ui/beheer/BeheerGuardClient';
import { triggerCsvDownload } from '@/lib/utils/export';
import { exportTripGroupingCsvAction } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import {
    assignTripGroupAction,
    createTripGroupAction,
    deleteTripGroupAction,
    updateTripGroupAction,
} from '@/server/actions/beheer/reis/beheer-reis-groups.actions';
import ReisGroupCard from './ReisGroupCard';
import ReisGroupFormModal from './ReisGroupFormModal';
import ReisGroupingMailModal from './ReisGroupingMailModal';

interface ReisGroupingIslandProps {
    trips: Trip[];
    trip: Trip;
    isArchived: boolean;
    defaultActiveTrip: BeheerTripSummary | null;
    initialGroups: TripGroup[];
    initialSignups: TripSignup[];
}

export default function ReisGroupingIsland({
    trips,
    trip,
    isArchived,
    defaultActiveTrip,
    initialGroups,
    initialSignups,
}: ReisGroupingIslandProps) {
    const { showToast } = useBeheerToast();
    const { canExport } = useGuardAccess();
    const [isExporting, setIsExporting] = useState(false);
    const isBusTrip = Boolean(trip.is_bus_trip);

    const [activeTab, setActiveTab] = useState<TripGroupType>('room');
    const [groups, setGroups] = useState<TripGroup[]>(initialGroups);
    const [signups, setSignups] = useState<TripSignup[]>(initialSignups);
    const [groupPendingDelete, setGroupPendingDelete] = useState<TripGroup | null>(null);

    useEffect(() => {
        setGroups(initialGroups);
        setSignups(initialSignups);
    }, [initialGroups, initialSignups, trip.id]);

    const [modalOpen, setModalOpen] = useState(false);
    const [mailModalOpen, setMailModalOpen] = useState(false);
    const [editingGroup, setEditingGroup] = useState<TripGroup | null>(null);
    const [modalError, setModalError] = useState<string | null>(null);
    const [submittingModal, setSubmittingModal] = useState(false);

    const [assigningSignupId, setAssigningSignupId] = useState<number | null>(null);
    const [togglingLockId, setTogglingLockId] = useState<number | null>(null);
    const [deletingGroupId, setDeletingGroupId] = useState<number | null>(null);

    const effectiveTab: TripGroupType = activeTab === 'bus' && !isBusTrip ? 'room' : activeTab;

    const activeSignups = useMemo(
        () => signups.filter((s) => s.status !== 'cancelled' && s.status !== 'waitlist'),
        [signups]
    );

    const filteredGroups = useMemo(
        () =>
            groups
                .filter((g) => g.type === effectiveTab)
                .sort((a, b) => a.display_order - b.display_order || a.id - b.id),
        [groups, effectiveTab]
    );

    const membersByGroupId = useMemo(() => {
        const map = new Map<number, TripSignup[]>();
        for (const signup of activeSignups) {
            const assignedId = effectiveTab === 'room' ? signup.room_id : signup.bus_id;
            if (!assignedId) continue;
            const list = map.get(assignedId);
            if (list) {
                list.push(signup);
            } else {
                map.set(assignedId, [signup]);
            }
        }
        return map;
    }, [activeSignups, effectiveTab]);

    const unassignedSignups = useMemo(
        () => activeSignups.filter((s) => (effectiveTab === 'room' ? !s.room_id : !s.bus_id)),
        [activeSignups, effectiveTab]
    );

    const moveOptions = useMemo(() => {
        const groupOpts = filteredGroups.map((g) => {
            const count = membersByGroupId.get(g.id)?.length ?? 0;
            const lockSuffix = g.is_locked ? ' [Op slot]' : '';
            return {
                value: String(g.id),
                label: `${g.name} (${count}/${g.capacity})${lockSuffix}`,
            };
        });
        return [{ value: 'unassigned', label: 'Oningedeeld' }, ...groupOpts];
    }, [filteredGroups, membersByGroupId]);

    const assignOptions = useMemo(
        () => moveOptions.filter((opt) => opt.value !== 'unassigned'),
        [moveOptions]
    );

    const totalCapacity = useMemo(
        () => filteredGroups.reduce((sum, g) => sum + g.capacity, 0),
        [filteredGroups]
    );

    const totalAssigned = activeSignups.length - unassignedSignups.length;
    const typeLabel = effectiveTab === 'room' ? 'kamer' : 'bus';

    const openCreateModal = () => {
        setEditingGroup(null);
        setModalError(null);
        setModalOpen(true);
    };

    const openEditModal = (group: TripGroup) => {
        setEditingGroup(group);
        setModalError(null);
        setModalOpen(true);
    };

    const handleModalSubmit = async (values: {
        name: string;
        capacity: number;
        notes: string | null;
        is_locked: boolean;
        display_order: number;
    }) => {
        setSubmittingModal(true);
        setModalError(null);
        try {
            if (editingGroup) {
                const res = await updateTripGroupAction({
                    id: editingGroup.id,
                    ...values,
                });
                if (!res.success) {
                    setModalError(res.error);
                    return;
                }
                setGroups((prev) => prev.map((g) => (g.id === res.group.id ? res.group : g)));
                showToast(`${res.group.name} bijgewerkt`, 'success');
            } else {
                const res = await createTripGroupAction({
                    trip_id: trip.id,
                    type: effectiveTab,
                    ...values,
                });
                if (!res.success) {
                    setModalError(res.error);
                    return;
                }
                setGroups((prev) => [...prev, res.group]);
                showToast(`${res.group.name} toegevoegd`, 'success');
            }
            setModalOpen(false);
        } finally {
            setSubmittingModal(false);
        }
    };

    const handleToggleLock = async (group: TripGroup) => {
        setTogglingLockId(group.id);
        try {
            const res = await updateTripGroupAction({
                id: group.id,
                is_locked: !group.is_locked,
            });
            if (!res.success) {
                showToast(res.error, 'error');
                return;
            }
            setGroups((prev) => prev.map((g) => (g.id === res.group.id ? res.group : g)));
            showToast(
                res.group.is_locked
                    ? `${res.group.name} op slot gezet voor deelnemers`
                    : `${res.group.name} ontgrendeld voor deelnemers`,
                'success'
            );
        } finally {
            setTogglingLockId(null);
        }
    };

    const handleConfirmDeleteGroup = async () => {
        if (!groupPendingDelete) return;
        const group = groupPendingDelete;

        setDeletingGroupId(group.id);
        try {
            const res = await deleteTripGroupAction(group.id);
            setGroupPendingDelete(null);
            if (!res.success) {
                showToast(res.error, 'error');
                return;
            }
            setGroups((prev) => prev.filter((g) => g.id !== group.id));
            setSignups((prev) =>
                prev.map((s) => {
                    if (group.type === 'room' && s.room_id === group.id) {
                        return { ...s, room_id: null };
                    }
                    if (group.type === 'bus' && s.bus_id === group.id) {
                        return { ...s, bus_id: null };
                    }
                    return s;
                })
            );
            showToast(`${group.name} verwijderd`, 'success');
        } finally {
            setDeletingGroupId(null);
        }
    };

    const handleAssign = async (signupId: number, targetGroupId: number | null) => {
        setAssigningSignupId(signupId);
        try {
            const res = await assignTripGroupAction({
                tripId: trip.id,
                signupId,
                type: effectiveTab,
                groupId: targetGroupId,
            });
            if (!res.success) {
                showToast(res.error, 'error');
                return;
            }

            setSignups((prev) =>
                prev.map((s) => {
                    if (s.id !== signupId) return s;
                    return effectiveTab === 'room'
                        ? { ...s, room_id: targetGroupId }
                        : { ...s, bus_id: targetGroupId };
                })
            );

            if (res.overCapacityWarning && res.occupiedAfter !== null && res.capacity !== null) {
                showToast(
                    `Let op: capaciteit overschreden (${res.occupiedAfter}/${res.capacity}). Deelnemer is wel ingedeeld.`,
                    'warning'
                );
            } else {
                showToast(
                    targetGroupId === null ? 'Deelnemer ontkoppeld' : 'Indeling bijgewerkt',
                    'success'
                );
            }
        } finally {
            setAssigningSignupId(null);
        }
    };

    const handleExportGroupingCSV = async () => {
        if (!canExport || isExporting) return;
        setIsExporting(true);
        try {
            const res = await exportTripGroupingCsvAction(trip.id);
            if (!res.success) {
                showToast(res.error || 'Exporteren mislukt.', 'error');
                return;
            }
            if (res.rowCount === 0) {
                showToast('Geen indeling of deelnemers om te exporteren.', 'info');
                return;
            }
            triggerCsvDownload(res.csv, res.filename);
            showToast('Indelings-CSV succesvol gegenereerd', 'success');
        } catch {
            showToast('Exporteren mislukt.', 'error');
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={`${trip.name ?? 'Reis'} - Indeling`}
                    backHref={buildBeheerReisHref('/beheer/reis', trip.id)}
                    badge={
                        <Group gap="xs" wrap="wrap">
                            <Badge color={trip.allow_group_selection ? 'success' : 'accent'} variant="light">
                                {trip.allow_group_selection
                                    ? 'Deelnemerkeuze open'
                                    : 'Deelnemerkeuze gesloten'}
                            </Badge>
                            <Badge color="brand" variant="light" leftSection={<Users size={12} />}>
                                {totalAssigned} / {activeSignups.length} ingedeeld (cap. {totalCapacity})
                            </Badge>
                        </Group>
                    }
                    actions={
                        <Group gap="xs" wrap="wrap">
                            <BeheerReisSwitcher trips={trips} activeTripId={trip.id} />
                            <Button
                                type="button"
                                variant="light"
                                size="sm"
                                leftSection={<Mail size={14} />}
                                onClick={() => setMailModalOpen(true)}
                            >
                                Indeling mailen
                            </Button>
                            {canExport && (
                                <Button
                                    type="button"
                                    color="success"
                                    size="sm"
                                    loading={isExporting}
                                    disabled={isExporting}
                                    leftSection={<Download size={14} />}
                                    onClick={() => { void handleExportGroupingCSV(); }}
                                >
                                    Exporteer Indeling (CSV)
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                leftSection={<Plus size={14} />}
                                onClick={openCreateModal}
                            >
                                Nieuwe {typeLabel}
                            </Button>
                        </Group>
                    }
                />

                {isArchived && (
                    <ArchivedTripBanner trip={trip} defaultActiveTrip={defaultActiveTrip} />
                )}

                <Tabs
                    value={effectiveTab}
                    onChange={(val) => {
                        if (val === 'room' || val === 'bus') setActiveTab(val);
                    }}
                >
                    <Tabs.List>
                        <Tabs.Tab value="room" leftSection={<BedDouble size={16} />}>
                            Kamers ({groups.filter((g) => g.type === 'room').length})
                        </Tabs.Tab>
                        {isBusTrip && (
                            <Tabs.Tab value="bus" leftSection={<Bus size={16} />}>
                                Bussen ({groups.filter((g) => g.type === 'bus').length})
                            </Tabs.Tab>
                        )}
                    </Tabs.List>
                </Tabs>

                <Card withBorder padding="lg">
                    <Stack gap="md">
                        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                            <Group gap="xs">
                                <Title order={2} size="h5" c="brand">
                                    Oningedeelde deelnemers
                                </Title>
                                <Badge color={unassignedSignups.length > 0 ? 'accent' : 'success'}>
                                    {unassignedSignups.length}
                                </Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                                Alleen actieve aanmeldingen (wachtlijst en geannuleerd worden niet meegenomen)
                            </Text>
                        </Group>
                        <Divider />

                        {unassignedSignups.length === 0 ? (
                            <Text size="sm" c="dimmed" fs="italic">
                                Alle actieve deelnemers zijn ingedeeld.
                            </Text>
                        ) : (
                            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
                                {unassignedSignups.map((signup) => {
                                    const fullName = `${signup.first_name} ${signup.last_name}`.trim();
                                    return (
                                        <Paper key={signup.id} withBorder p="sm">
                                            <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                                                <Stack gap={2}>
                                                    <Group gap="xs" wrap="wrap">
                                                        <Text size="sm" fw={600}>
                                                            {fullName}
                                                        </Text>
                                                        {signup.role === 'crew' && (
                                                            <Badge size="xs" color="brand" variant="light">
                                                                Crew
                                                            </Badge>
                                                        )}
                                                        {effectiveTab === 'bus' && isBusTrip && signup.willing_to_drive && (
                                                            <Badge size="xs" color="success" leftSection={<Car size={10} />}>
                                                                Chauffeur
                                                            </Badge>
                                                        )}
                                                        <Badge
                                                            size="xs"
                                                            color={signup.deposit_paid ? 'success' : 'accent'}
                                                            variant="light"
                                                        >
                                                            {signup.deposit_paid ? 'Aanbetaald' : 'Niet aanbetaald'}
                                                        </Badge>
                                                    </Group>
                                                    <Text size="xs" c="dimmed">
                                                        {signup.email}
                                                    </Text>
                                                </Stack>

                                                <Select
                                                    size="xs"
                                                    w={{ base: '100%', sm: 200 }}
                                                    placeholder={
                                                        assignOptions.length > 0
                                                            ? `Kies ${typeLabel}...`
                                                            : `Maak eerst een ${typeLabel} aan`
                                                    }
                                                    data={assignOptions}
                                                    value={null}
                                                    disabled={assignOptions.length === 0 || assigningSignupId === signup.id}
                                                    aria-label={`Deel ${fullName} in`}
                                                    onChange={(val) => {
                                                        if (!val) return;
                                                        void handleAssign(signup.id, Number(val));
                                                    }}
                                                />
                                            </Group>
                                        </Paper>
                                    );
                                })}
                            </SimpleGrid>
                        )}
                    </Stack>
                </Card>

                {filteredGroups.length === 0 ? (
                    <Alert color="brand">
                        Er zijn nog geen {effectiveTab === 'room' ? 'kamers' : 'bussen'} aangemaakt voor deze reis. Klik op &quot;Nieuwe {typeLabel}&quot; om te beginnen.
                    </Alert>
                ) : (
                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
                        {filteredGroups.map((group) => (
                            <ReisGroupCard
                                key={group.id}
                                group={group}
                                members={membersByGroupId.get(group.id) ?? []}
                                groupType={effectiveTab}
                                isBusTrip={isBusTrip}
                                moveOptions={moveOptions}
                                assigningSignupId={assigningSignupId}
                                togglingLockId={togglingLockId}
                                deletingGroupId={deletingGroupId}
                                onEdit={openEditModal}
                                onToggleLock={(g) => {
                                    void handleToggleLock(g);
                                }}
                                onDelete={(g) => {
                                    setGroupPendingDelete(g);
                                }}
                                onAssign={(signupId, targetGroupId) => {
                                    void handleAssign(signupId, targetGroupId);
                                }}
                            />
                        ))}
                    </SimpleGrid>
                )}
            </Stack>

            <ReisGroupFormModal
                opened={modalOpen}
                groupType={effectiveTab}
                editingGroup={editingGroup}
                nextDisplayOrder={filteredGroups.length}
                submitting={submittingModal}
                error={modalError}
                onClose={() => setModalOpen(false)}
                onSubmit={(values) => {
                    void handleModalSubmit(values);
                }}
            />

            <ReisGroupingMailModal
                opened={mailModalOpen}
                trip={trip}
                signups={signups}
                onClose={() => setMailModalOpen(false)}
                onSent={(queuedCount) => {
                    showToast(
                        `${queuedCount} persoonlijke indelingsmail${queuedCount === 1 ? '' : 's'} in de wachtrij gezet.`,
                        'success'
                    );
                }}
            />

            <ConfirmModal
                opened={groupPendingDelete !== null}
                onClose={() => setGroupPendingDelete(null)}
                onConfirm={() => {
                    void handleConfirmDeleteGroup();
                }}
                title={`${typeLabel === 'kamer' ? 'Kamer' : 'Bus'} verwijderen`}
                message={
                    groupPendingDelete
                        ? (membersByGroupId.get(groupPendingDelete.id)?.length ?? 0) > 0
                            ? `Weet je zeker dat je "${groupPendingDelete.name}" wilt verwijderen? ${membersByGroupId.get(groupPendingDelete.id)?.length ?? 0} deelnemer(s) komen terug bij Oningedeeld.`
                            : `Weet je zeker dat je "${groupPendingDelete.name}" wilt verwijderen?`
                        : ''
                }
                confirmLabel="Verwijderen"
                confirmColor="error"
                loading={deletingGroupId !== null}
            />
        </Container>
    );
}
