'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
    AlertTriangle,
    CalendarClock,
    CalendarPlus,
    Camera,
    Check,
    CheckCircle2,
    ClipboardList,
    HandHelping,
    Image as ImageIcon,
    Link2,
    Pencil,
    RotateCcw,
    Search,
    X,
} from 'lucide-react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Divider,
    Group,
    Paper,
    SegmentedControl,
    Select,
    SimpleGrid,
    Stack,
    Tabs,
    Text,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import {
    CAMERA_KIT_DESCRIPTION,
    CAMERA_PHOTO_STATUSES,
    CAMERA_PHOTO_STATUS_LABEL,
    type CameraPhotoStatus,
    type CameraBeheerLoan,
    type CameraBeheerRequest,
    type CameraPhotographerOption,
    type CameraRequestStatus,
    type CameraScheduleEventOption,
} from '@salvemundi/validations';
import CameraLoansPanel from './CameraLoansPanel';
import CameraRequestModal from './CameraRequestModal';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import {
    handoutCameraAction,
    saveCameraRequestAction,
    setCameraPhotoStatusAction,
} from '@/server/actions/beheer/camera/beheer-camera.actions';
import { STATUS_LABEL } from '@/components/islands/camera/camera-utils';

interface Props {
    requests: CameraBeheerRequest[];
    photographers: CameraPhotographerOption[];
    loans: CameraBeheerLoan[];
    scheduleOptions: CameraScheduleEventOption[];
    canManageCamera: boolean;
}

type Tab = 'pending' | 'upcoming' | 'loans' | 'archive';
type ArchiveFilter = 'all' | 'past' | 'photos_open' | 'photos_done' | 'inactive';
type Toast = ReturnType<typeof useBeheerToast>['showToast'];

function formatPeriod(r: CameraBeheerRequest): string {
    const from = `${formatDate(r.start_date, 'd MMM yyyy')}${r.start_time ? ` ${r.start_time}` : ''}`;
    const to = `${formatDate(r.end_date, 'd MMM yyyy')}${r.end_time ? ` ${r.end_time}` : ''}`;
    return r.start_date === r.end_date && !r.start_time && !r.end_time ? from : `${from} – ${to}`;
}

function formatMonthHeading(isoDate: string): string {
    const [year, month] = isoDate.split('-').map(Number);
    if (!year || !month) return isoDate;
    return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('nl-NL', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

function getStatusBadgeProps(status: CameraRequestStatus): { color?: string; variant: 'light' | 'default' } {
    switch (status) {
        case 'requested':
            return { color: 'accent', variant: 'light' };
        case 'approved':
            return { color: 'success', variant: 'light' };
        case 'rejected':
            return { color: 'error', variant: 'light' };
        case 'cancelled':
            return { variant: 'default' };
    }
}

const PHOTO_STATUS_LABEL_MAP = new Map<string, string>(Object.entries(CAMERA_PHOTO_STATUS_LABEL));

/** Duidelijke weergave van de foto-status van een geweest evenement in het archief. */
const PHOTO_STATUS_DISPLAY = new Map<CameraPhotoStatus, { color: string; title: string; short: string }>([
    ['not_started', { color: 'error', title: "Foto's nog niet geëdit", short: 'Niet geëdit' }],
    ['editing', { color: 'accent', title: "Foto's worden geëdit", short: 'Editen' }],
    ['done', { color: 'success', title: "Foto's staan online", short: 'Online' }],
]);

function PhotoStatusPanel({ request, showToast }: { request: CameraBeheerRequest; showToast: Toast }) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [value, setValue] = useState<CameraPhotoStatus>(request.photo_status);
    const display = PHOTO_STATUS_DISPLAY.get(value);
    const color = display?.color ?? 'brand';

    const change = (next: string) => {
        if (next === value) return;
        const previous = value;
        setValue(next as CameraPhotoStatus);
        startTransition(async () => {
            const result = await setCameraPhotoStatusAction({ id: request.id, photo_status: next });
            if (result.success) {
                showToast(`Foto-status van ${request.event_name} bijgewerkt`, 'success');
                router.refresh();
            } else {
                setValue(previous);
                showToast(result.error, 'error');
            }
        });
    };

    return (
        <Paper
            p="sm"
            style={{
                backgroundColor: `var(--mantine-color-${color}-light)`,
                border: `1px solid var(--mantine-color-${color}-filled)`,
            }}
        >
            <Stack gap="xs">
                <Group gap={6} wrap="nowrap">
                    <Text span c={color} lh={1}>
                        {value === 'done' ? <CheckCircle2 size={16} /> : <ImageIcon size={16} />}
                    </Text>
                    <Text size="sm" fw={800} c={color}>{display?.title}</Text>
                </Group>
                <SegmentedControl
                    fullWidth
                    size="xs"
                    value={value}
                    onChange={change}
                    disabled={isPending}
                    color={color}
                    aria-label={`Foto-status van ${request.event_name}`}
                    data={CAMERA_PHOTO_STATUSES.map((st) => ({
                        value: st,
                        label: PHOTO_STATUS_DISPLAY.get(st)?.short ?? st,
                    }))}
                />
            </Stack>
        </Paper>
    );
}

function HandoutForm({ request, showToast }: { request: CameraBeheerRequest; showToast: Toast }) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');

    const submit = () => {
        startTransition(async () => {
            const result = await handoutCameraAction({ request_id: request.id, note });
            if (result.success) {
                showToast('Camera-set meegegeven', 'success');
                setOpen(false);
                router.refresh();
            } else {
                showToast(result.error, 'error');
            }
        });
    };

    if (!open) {
        return (
            <Button
                type="button"
                size="xs"
                onClick={() => setOpen(true)}
                leftSection={<HandHelping size={14} />}
            >
                Meegeven
            </Button>
        );
    }

    return (
        <Paper withBorder p="md" w="100%">
            <Stack gap="sm">
                <Text size="xs" fw={700}>
                    De camera gaat altijd als complete set mee ({CAMERA_KIT_DESCRIPTION}). Controleer samen met de lener of alles in de tas zit.
                </Text>
                <TextInput
                    size="xs"
                    value={note}
                    maxLength={500}
                    placeholder="Opmerking bij meegeven (optioneel)"
                    onChange={(e) => setNote(e.currentTarget.value)}
                />
                <Group gap="xs">
                    <Button
                        type="button"
                        size="xs"
                        onClick={submit}
                        loading={isPending}
                        leftSection={<HandHelping size={14} />}
                    >
                        Bevestig meegeven
                    </Button>
                    <Button type="button" size="xs" variant="default" onClick={() => setOpen(false)}>
                        Annuleren
                    </Button>
                </Group>
            </Stack>
        </Paper>
    );
}

/** Goedkeuren vraagt altijd wie de fotograaf is (voorstel van de aanvrager staat al ingevuld). */
function ApproveForm({
    request,
    photographers,
    showToast,
}: {
    request: CameraBeheerRequest;
    photographers: CameraPhotographerOption[];
    showToast: Toast;
}) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [open, setOpen] = useState(false);
    const initial =
        request.assigned_photographer_user_id ??
        (photographers.some((p) => p.id === request.proposed_photographer_user_id)
            ? request.proposed_photographer_user_id
            : null);
    const [photographerId, setPhotographerId] = useState<string | null>(initial);

    const submit = () => {
        if (!photographerId) return;
        startTransition(async () => {
            const result = await saveCameraRequestAction({
                id: request.id,
                status: 'approved',
                photo_status: request.photo_status,
                assigned_photographer_user_id: photographerId,
                note_admin: request.note_admin,
            });
            if (result.success) {
                showToast('Aanvraag goedgekeurd', 'success');
                setOpen(false);
                router.refresh();
            } else {
                showToast(result.error, 'error');
            }
        });
    };

    if (!open) {
        return (
            <Button
                type="button"
                color="success"
                size="xs"
                onClick={() => setOpen(true)}
                leftSection={<Check size={14} />}
            >
                Goedkeuren
            </Button>
        );
    }

    return (
        <Paper withBorder p="md" w="100%">
            <Stack gap="sm">
                <Select
                    size="xs"
                    label="Wie is de fotograaf bij dit evenement?"
                    placeholder="Kies een fotograaf"
                    data={photographers.map((p) => ({ value: p.id, label: p.name }))}
                    value={photographerId}
                    onChange={setPhotographerId}
                    searchable
                    withAsterisk
                    nothingFoundMessage="Geen fotograaf gevonden"
                    description={
                        request.proposed_photographer_name
                            ? `Voorstel van de aanvrager: ${request.proposed_photographer_name}`
                            : 'De fotograaf krijgt automatisch een e-mail.'
                    }
                />
                <Group gap="xs">
                    <Button
                        type="button"
                        color="success"
                        size="xs"
                        onClick={submit}
                        loading={isPending}
                        disabled={!photographerId}
                        leftSection={<Check size={14} />}
                    >
                        Bevestig goedkeuren
                    </Button>
                    <Button type="button" size="xs" variant="default" onClick={() => setOpen(false)}>
                        Annuleren
                    </Button>
                </Group>
            </Stack>
        </Paper>
    );
}

function RequestCard({
    request,
    loan,
    showToast,
    canManageCamera,
    onEdit,
    photographers,
    showPhotoStatus = false,
}: {
    request: CameraBeheerRequest;
    loan: CameraBeheerLoan | undefined;
    photographers: CameraPhotographerOption[];
    showToast: Toast;
    canManageCamera: boolean;
    onEdit: (request: CameraBeheerRequest) => void;
    /** In het archief: foto-status van geweeste evenementen groot tonen en direct aanpasbaar maken. */
    showPhotoStatus?: boolean;
}) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();

    const quickChangeStatus = (status: CameraRequestStatus, message: string) => {
        startTransition(async () => {
            const result = await saveCameraRequestAction({
                id: request.id,
                status,
                photo_status: request.photo_status,
                assigned_photographer_user_id:
                    request.assigned_photographer_user_id ??
                    (status === 'approved' ? request.proposed_photographer_user_id : null),
                note_admin: request.note_admin,
            });
            if (result.success) {
                showToast(message, 'success');
                router.refresh();
            } else {
                showToast(result.error, 'error');
            }
        });
    };

    const active = request.status === 'requested' || request.status === 'approved';
    const needsPhotographer = active && !request.assigned_photographer_user_id;
    const statusBadge = getStatusBadgeProps(request.status);
    const photoPanel = showPhotoStatus && request.status === 'approved';
    const photoColor = photoPanel ? PHOTO_STATUS_DISPLAY.get(request.photo_status)?.color : undefined;

    return (
        <Card
            withBorder
            padding="lg"
            style={photoColor ? { borderLeft: `4px solid var(--mantine-color-${photoColor}-filled)` } : undefined}
        >
            <Stack gap="sm">
                <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
                    <Group gap="xs" wrap="wrap">
                        <Text size="sm" fw={700}>{request.event_name}</Text>
                        <Badge color={statusBadge.color} variant={statusBadge.variant}>
                            {STATUS_LABEL[request.status]}
                        </Badge>
                        {request.event_id && (
                            <Badge color="brand" variant="light" leftSection={<Link2 size={10} />}>
                                Activiteit
                            </Badge>
                        )}
                        {request.overlap && (
                            <Tooltip label={`Overlapt met:\n${request.overlaps_with.join('\n')}`} multiline>
                                <Badge color="error" leftSection={<AlertTriangle size={12} />}>
                                    Overlap
                                </Badge>
                            </Tooltip>
                        )}
                        {loan && (
                            <Badge color={loan.returned_on ? 'success' : 'accent'}>
                                {loan.returned_on ? 'Teruggebracht' : 'Meegegeven'}
                            </Badge>
                        )}
                    </Group>

                    {canManageCamera && (
                        <Button
                            type="button"
                            size="compact-xs"
                            variant="light"
                            onClick={() => onEdit(request)}
                            leftSection={<Pencil size={12} />}
                        >
                            Bewerken
                        </Button>
                    )}
                </Group>

                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={4}>
                    <Text size="xs" fw={700}>{formatPeriod(request)}</Text>
                    <Text size="xs" c="dimmed">
                        Aanvrager: {request.requester_name}
                        {request.requester_email && ` (${request.requester_email})`}
                    </Text>
                    <Text size="xs" c="dimmed">
                        Fotograaf:{' '}
                        {request.assigned_photographer_name ??
                            (request.proposed_photographer_name
                                ? `${request.proposed_photographer_name} (voorstel)`
                                : 'Nog niemand')}
                    </Text>
                    {request.status === 'approved' && !photoPanel && (
                        <Text size="xs" c="dimmed">
                            Foto&apos;s: {PHOTO_STATUS_LABEL_MAP.get(request.photo_status) ?? request.photo_status}
                        </Text>
                    )}
                </SimpleGrid>

                {photoPanel && <PhotoStatusPanel request={request} showToast={showToast} />}

                {request.note && (
                    <Text size="xs" c="dimmed">Opmerking aanvrager: {request.note}</Text>
                )}
                {request.note_admin && (
                    <Text size="xs" c="dimmed">Opmerking beheer: {request.note_admin}</Text>
                )}

                {needsPhotographer && (
                    <Group gap={6}>
                        <Text span c="error" lh={1}><AlertTriangle size={14} /></Text>
                        <Text size="xs" fw={700} c="error">Fotograaf nog regelen</Text>
                    </Group>
                )}

                {canManageCamera && (
                    <Group gap="xs" wrap="wrap" pt={4}>
                        {request.status === 'requested' && (
                            <>
                                <ApproveForm request={request} photographers={photographers} showToast={showToast} />
                                <Button
                                    type="button"
                                    color="error"
                                    size="xs"
                                    variant="light"
                                    loading={isPending}
                                    onClick={() => quickChangeStatus('rejected', 'Aanvraag afgewezen')}
                                    leftSection={<X size={14} />}
                                >
                                    Afwijzen
                                </Button>
                            </>
                        )}

                        {request.status === 'approved' && (
                            <>
                                {!loan && <HandoutForm request={request} showToast={showToast} />}
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="default"
                                    loading={isPending}
                                    onClick={() => quickChangeStatus('cancelled', 'Aanvraag geannuleerd')}
                                >
                                    Annuleren
                                </Button>
                            </>
                        )}

                        {(request.status === 'rejected' || request.status === 'cancelled') && (
                            <Button
                                type="button"
                                size="xs"
                                variant="default"
                                loading={isPending}
                                onClick={() => quickChangeStatus('requested', 'Teruggezet naar aangevraagd')}
                                leftSection={<RotateCcw size={14} />}
                            >
                                Terugzetten
                            </Button>
                        )}
                    </Group>
                )}
            </Stack>
        </Card>
    );
}

export default function BeheerCameraIsland({
    requests,
    photographers,
    loans,
    scheduleOptions,
    canManageCamera,
}: Props) {
    const { showToast } = useBeheerToast();
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });

    const groups = useMemo(() => {
        const pending = requests
            .filter((r) => r.status === 'requested')
            .sort((a, b) => a.start_date.localeCompare(b.start_date));
        const upcoming = requests
            .filter((r) => r.status === 'approved' && r.end_date >= today)
            .sort((a, b) => a.start_date.localeCompare(b.start_date));
        // Geweeste fotograaf-activiteiten met openstaande foto's eerst, daarna nieuwste eerst.
        const photoRank = (r: CameraBeheerRequest) =>
            r.status !== 'approved' ? 3 : r.photo_status === 'not_started' ? 0 : r.photo_status === 'editing' ? 1 : 2;
        const archive = requests
            .filter(
                (r) => r.status === 'rejected' || r.status === 'cancelled' || (r.status === 'approved' && r.end_date < today),
            )
            .sort((a, b) => photoRank(a) - photoRank(b) || b.start_date.localeCompare(a.start_date));
        return { pending, upcoming, archive };
    }, [requests, today]);

    const [tab, setTab] = useState<Tab>(() => (groups.pending.length > 0 ? 'pending' : 'upcoming'));
    const [modalOpened, setModalOpened] = useState(false);
    const [editingRequest, setEditingRequest] = useState<CameraBeheerRequest | null>(null);
    const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>('past');
    const [archiveQuery, setArchiveQuery] = useState('');

    const loanByRequest = useMemo(() => new Map(loans.map((l) => [l.request_id, l])), [loans]);
    const openLoan = loans.find((l) => l.returned_on === null);
    const todayReservation = useMemo(
        () => groups.upcoming.find((r) => r.start_date <= today && r.end_date >= today) ?? null,
        [groups.upcoming, today],
    );
    const nextUpcoming = useMemo(
        () => groups.upcoming.find((r) => r.id !== todayReservation?.id) ?? todayReservation,
        [groups.upcoming, todayReservation],
    );

    const missingPhotographerCount = useMemo(
        () =>
            requests.filter(
                (r) =>
                    (r.status === 'requested' || (r.status === 'approved' && r.end_date >= today)) &&
                    !r.assigned_photographer_user_id,
            ).length,
        [requests, today],
    );

    const pastCount = useMemo(
        () => groups.archive.filter((r) => r.status === 'approved').length,
        [groups.archive],
    );

    const openPhotosCount = useMemo(
        () =>
            groups.archive.filter((r) => r.status === 'approved' && r.photo_status !== 'done').length,
        [groups.archive],
    );

    // Chronologische maandgroepering voor Goedgekeurd (vervangt de aparte kalender-tab).
    const upcomingByMonth = useMemo(() => {
        const map = new Map<string, CameraBeheerRequest[]>();
        for (const r of groups.upcoming) {
            const key = r.start_date.slice(0, 7);
            const bucket = map.get(key) ?? [];
            bucket.push(r);
            map.set(key, bucket);
        }
        return Array.from(map.entries()).map(([monthKey, items]) => ({
            monthKey,
            label: formatMonthHeading(`${monthKey}-01`),
            items,
        }));
    }, [groups.upcoming]);

    const filteredArchive = useMemo(() => {
        const q = archiveQuery.trim().toLowerCase();
        return groups.archive.filter((r) => {
            if (archiveFilter === 'past' && r.status !== 'approved') {
                return false;
            }
            if (archiveFilter === 'photos_open' && !(r.status === 'approved' && r.photo_status !== 'done')) {
                return false;
            }
            if (archiveFilter === 'photos_done' && !(r.status === 'approved' && r.photo_status === 'done')) {
                return false;
            }
            if (archiveFilter === 'inactive' && r.status !== 'rejected' && r.status !== 'cancelled') {
                return false;
            }
            if (!q) return true;
            return (
                r.event_name.toLowerCase().includes(q) ||
                r.requester_name.toLowerCase().includes(q) ||
                (r.assigned_photographer_name ?? '').toLowerCase().includes(q)
            );
        });
    }, [groups.archive, archiveFilter, archiveQuery]);

    const openCreateModal = () => {
        setEditingRequest(null);
        setModalOpened(true);
    };

    const openEditModal = (req: CameraBeheerRequest) => {
        setEditingRequest(req);
        setModalOpened(true);
    };

    return (
        <Stack gap="lg">
            <SimpleGrid cols={{ base: 1, md: 3 }} spacing="sm">
                <Alert
                    color={
                        openLoan
                            ? openLoan.days_late > 0
                                ? 'error'
                                : 'brand'
                            : todayReservation
                              ? 'accent'
                              : 'success'
                    }
                    icon={<Camera size={16} />}
                >
                    <Text size="xs" fw={700}>
                        {openLoan
                            ? `Uitgeleend aan ${openLoan.borrower_name} (${openLoan.event_name}), tot ${formatDate(openLoan.agreed_end_date, 'd MMM')}${openLoan.days_late > 0 ? ` – ${openLoan.days_late}d te laat` : ''}`
                            : todayReservation
                              ? `Vandaag gereserveerd: ${todayReservation.event_name}${todayReservation.start_time ? ` (${todayReservation.start_time})` : ''}${todayReservation.assigned_photographer_name ? ` – ${todayReservation.assigned_photographer_name}` : ''} (nog niet meegegeven)`
                              : nextUpcoming
                                ? `In het hok · vrij tot ${formatDate(nextUpcoming.start_date, 'd MMM yyyy')}`
                                : 'In het hok · geen aankomende reserveringen'}
                    </Text>
                </Alert>

                <Paper withBorder p="sm">
                    <Text size="xs" c="dimmed" fw={600}>Eerstvolgende reservering</Text>
                    {nextUpcoming ? (
                        <Text size="xs" fw={700} mt={2}>
                            {nextUpcoming.event_name} · {formatDate(nextUpcoming.start_date, 'd MMM yyyy')}
                            {nextUpcoming.assigned_photographer_name ? ` (${nextUpcoming.assigned_photographer_name})` : ' (geen fotograaf)'}
                        </Text>
                    ) : (
                        <Text size="xs" c="dimmed" mt={2}>Geen aankomende reserveringen</Text>
                    )}
                </Paper>

                <Paper withBorder p="sm">
                    <Text size="xs" c="dimmed" fw={600}>Aandachtspunten</Text>
                    <Group gap="xs" mt={4} wrap="wrap">
                        <Badge size="xs" color={groups.pending.length > 0 ? 'accent' : 'success'} variant="light">
                            {groups.pending.length} te beoordelen
                        </Badge>
                        <Badge size="xs" color={missingPhotographerCount > 0 ? 'error' : 'success'} variant="light">
                            {missingPhotographerCount} zonder fotograaf
                        </Badge>
                        {openPhotosCount > 0 && (
                            <Badge size="xs" color="brand" variant="light">
                                {openPhotosCount} foto&apos;s open
                            </Badge>
                        )}
                    </Group>
                </Paper>
            </SimpleGrid>

            <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                <Tabs
                    value={tab}
                    onChange={(val) => {
                        if (val) setTab(val as Tab);
                    }}
                >
                    <Tabs.List>
                        <Tabs.Tab value="pending" leftSection={<CalendarClock size={14} />}>
                            Te beoordelen ({groups.pending.length})
                        </Tabs.Tab>
                        <Tabs.Tab value="upcoming" leftSection={<Camera size={14} />}>
                            Planning ({groups.upcoming.length})
                        </Tabs.Tab>
                        <Tabs.Tab value="loans" leftSection={<ClipboardList size={14} />}>
                            Uitleenlog ({loans.length})
                        </Tabs.Tab>
                        <Tabs.Tab value="archive">
                            Archief ({groups.archive.length})
                        </Tabs.Tab>
                    </Tabs.List>
                </Tabs>

                {canManageCamera && (
                    <Button
                        type="button"
                        size="xs"
                        onClick={openCreateModal}
                        leftSection={<CalendarPlus size={14} />}
                    >
                        Aanvraag inplannen
                    </Button>
                )}
            </Group>

            {tab === 'loans' && (
                <CameraLoansPanel loans={loans} today={today} showToast={showToast} canManageCamera={canManageCamera} />
            )}

            {tab === 'pending' && (
                groups.pending.length === 0 ? (
                    <Text py="xl" ta="center" size="sm" fw={700} c="dimmed">
                        Geen aanvragen die op beoordeling wachten.
                    </Text>
                ) : (
                    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                        {groups.pending.map((r) => (
                            <RequestCard
                                key={r.id}
                                request={r}
                                loan={loanByRequest.get(r.id)}
                                showToast={showToast}
                                canManageCamera={canManageCamera}
                                onEdit={openEditModal}
                                photographers={photographers}
                            />
                        ))}
                    </SimpleGrid>
                )
            )}

            {tab === 'upcoming' && (
                upcomingByMonth.length === 0 ? (
                    <Text py="xl" ta="center" size="sm" fw={700} c="dimmed">
                        Geen aankomende goedgekeurde aanvragen.
                    </Text>
                ) : (
                    <Stack gap="lg">
                        {upcomingByMonth.map(({ monthKey, label, items }) => (
                            <Stack key={monthKey} gap="sm">
                                <Group gap="sm" align="center">
                                    <Title order={3} size="h5" tt="capitalize" c="brand">
                                        {label}
                                    </Title>
                                    <Badge size="xs" variant="light">{items.length}</Badge>
                                </Group>
                                <Divider />
                                <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                                    {items.map((r) => (
                                        <RequestCard
                                            key={r.id}
                                            request={r}
                                            loan={loanByRequest.get(r.id)}
                                            showToast={showToast}
                                            canManageCamera={canManageCamera}
                                            onEdit={openEditModal}
                                            photographers={photographers}
                                        />
                                    ))}
                                </SimpleGrid>
                            </Stack>
                        ))}
                    </Stack>
                )
            )}

            {tab === 'archive' && (
                <Stack gap="md">
                    <Group justify="space-between" wrap="wrap" gap="sm">
                        <SegmentedControl
                            size="xs"
                            value={archiveFilter}
                            onChange={(val) => setArchiveFilter(val as ArchiveFilter)}
                            data={[
                                { value: 'past', label: `Geweest (${pastCount})` },
                                { value: 'photos_open', label: `Foto's open (${openPhotosCount})` },
                                { value: 'photos_done', label: "Foto's klaar" },
                                { value: 'inactive', label: 'Afgewezen / Geannuleerd' },
                                { value: 'all', label: `Alle (${groups.archive.length})` },
                            ]}
                        />
                        <TextInput
                            size="xs"
                            value={archiveQuery}
                            onChange={(e) => setArchiveQuery(e.currentTarget.value)}
                            placeholder="Zoek op activiteit, aanvrager of fotograaf..."
                            leftSection={<Search size={14} />}
                            miw={240}
                        />
                    </Group>

                    {filteredArchive.length === 0 ? (
                        <Text py="xl" ta="center" size="sm" fw={700} c="dimmed">
                            Geen aanvragen gevonden in het archief voor dit filter.
                        </Text>
                    ) : (
                        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                            {filteredArchive.map((r) => (
                                <RequestCard
                                    key={r.id}
                                    request={r}
                                    loan={loanByRequest.get(r.id)}
                                    showToast={showToast}
                                    canManageCamera={canManageCamera}
                                    onEdit={openEditModal}
                                    photographers={photographers}
                                    showPhotoStatus
                                />
                            ))}
                        </SimpleGrid>
                    )}
                </Stack>
            )}

            {canManageCamera && (
                <CameraRequestModal
                    opened={modalOpened}
                    onClose={() => setModalOpened(false)}
                    request={editingRequest}
                    existingRequests={requests}
                    scheduleOptions={scheduleOptions}
                    photographers={photographers}
                    showToast={showToast}
                />
            )}
        </Stack>
    );
}
