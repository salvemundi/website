'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays, Camera, Search } from 'lucide-react';
import {
    Card,
    Group,
    Loader,
    SegmentedControl,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    UnstyledButton,
} from '@mantine/core';
import {
    CAMERA_PHOTO_STATUSES,
    CAMERA_PHOTO_STATUS_LABEL,
    type CameraPhotoStatus,
} from '@salvemundi/validations';
import Link from '@/components/ui/Link';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { formatDate } from '@/shared/lib/utils/date';
import { setCameraPhotoStatusAction } from '@/server/actions/beheer/camera/beheer-camera.actions';

export interface FotoStatusRow {
    id: string;
    event_id: number | null;
    event_name: string;
    start_date: string;
    end_date: string;
    photographer_name: string | null;
    photo_status: CameraPhotoStatus;
}

type Filter = 'all' | CameraPhotoStatus;
type Toast = (message: string, type: 'success' | 'error') => void;

const STATUS_COLOR = new Map<CameraPhotoStatus, string>([
    ['not_started', 'error'],
    ['editing', 'accent'],
    ['done', 'success'],
]);
const STATUS_LABEL = new Map<CameraPhotoStatus, string>(
    CAMERA_PHOTO_STATUSES.map((s) => [s, CAMERA_PHOTO_STATUS_LABEL[s as keyof typeof CAMERA_PHOTO_STATUS_LABEL]]),
);
/** Korte labels zodat de drie knoppen ook op een smal scherm naast elkaar passen. */
const STATUS_SHORT_LABEL = new Map<CameraPhotoStatus, string>([
    ['not_started', 'Niet geëdit'],
    ['editing', 'Editen'],
    ['done', 'Online'],
]);
const STATUS_ORDER = new Map<CameraPhotoStatus, number>(CAMERA_PHOTO_STATUSES.map((s, i) => [s, i]));

function formatPeriod(row: FotoStatusRow): string {
    return row.start_date === row.end_date
        ? formatDate(row.start_date, 'd MMM yyyy')
        : `${formatDate(row.start_date, 'd MMM')} – ${formatDate(row.end_date, 'd MMM yyyy')}`;
}

/** Teltegel die ook als filter werkt: tik om alleen die status te tonen, nogmaals tikken toont alles. */
function StatusTile({
    status,
    count,
    active,
    onClick,
}: {
    status: CameraPhotoStatus;
    count: number;
    active: boolean;
    onClick: () => void;
}) {
    const color = STATUS_COLOR.get(status) ?? 'brand';
    return (
        <UnstyledButton
            onClick={onClick}
            aria-pressed={active}
            p={{ base: 'xs', sm: 'sm' }}
            style={{
                borderRadius: 'var(--mantine-radius-md)',
                border: `${active ? 2 : 1}px solid ${active ? `var(--mantine-color-${color}-filled)` : 'var(--mantine-color-default-border)'}`,
                backgroundColor: active ? `var(--mantine-color-${color}-light)` : undefined,
                minHeight: 64,
            }}
        >
            <Text size="xl" fw={800} c={color} lh={1.1}>{count}</Text>
            <Text size="xs" fw={600} c="dimmed" lh={1.2} mt={2}>
                <Text span hiddenFrom="sm" inherit>{STATUS_SHORT_LABEL.get(status)}</Text>
                <Text span visibleFrom="sm" inherit>{STATUS_LABEL.get(status)}</Text>
            </Text>
        </UnstyledButton>
    );
}

function FotoStatusCard({ row, showToast }: { row: FotoStatusRow; showToast: Toast }) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [value, setValue] = useState<CameraPhotoStatus>(row.photo_status);
    const color = STATUS_COLOR.get(value) ?? 'brand';

    const change = (next: string) => {
        if (next === value) return;
        const previous = value;
        setValue(next as CameraPhotoStatus);
        startTransition(async () => {
            const result = await setCameraPhotoStatusAction({ id: row.id, photo_status: next });
            if (result.success) {
                showToast(`Foto-status van ${row.event_name} bijgewerkt`, 'success');
                router.refresh();
            } else {
                setValue(previous);
                showToast(result.error, 'error');
            }
        });
    };

    return (
        <Card
            withBorder
            padding="md"
            style={{ borderLeft: `4px solid var(--mantine-color-${color}-filled)` }}
        >
            <Stack gap="sm">
                <Stack gap={4}>
                    <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                        {row.event_id ? (
                            <Text
                                size="sm"
                                fw={700}
                                component={Link}
                                href={`/activiteiten/${row.event_id}`}
                                style={{ wordBreak: 'break-word' }}
                            >
                                {row.event_name}
                            </Text>
                        ) : (
                            <Text size="sm" fw={700} style={{ wordBreak: 'break-word' }}>
                                {row.event_name}
                            </Text>
                        )}
                        {isPending && <Loader size={14} />}
                    </Group>
                    <Group gap="md" wrap="wrap">
                        <Group gap={4} wrap="nowrap">
                            <Text span c="dimmed" lh={1}><CalendarDays size={12} /></Text>
                            <Text size="xs" c="dimmed">{formatPeriod(row)}</Text>
                        </Group>
                        <Group gap={4} wrap="nowrap">
                            <Text span c="dimmed" lh={1}><Camera size={12} /></Text>
                            <Text size="xs" c="dimmed">{row.photographer_name ?? 'Geen fotograaf'}</Text>
                        </Group>
                    </Group>
                </Stack>

                <SegmentedControl
                    fullWidth
                    size="sm"
                    value={value}
                    onChange={change}
                    disabled={isPending}
                    color={color}
                    aria-label={`Foto-status van ${row.event_name}`}
                    data={CAMERA_PHOTO_STATUSES.map((s) => ({
                        value: s,
                        label: STATUS_SHORT_LABEL.get(s) ?? s,
                    }))}
                />
            </Stack>
        </Card>
    );
}

export default function FotoStatusIsland({ rows }: { rows: FotoStatusRow[] }) {
    const { showToast } = useBeheerToast();
    const [filter, setFilter] = useState<Filter>('all');
    const [query, setQuery] = useState('');

    const counts = useMemo(() => {
        const c = new Map<CameraPhotoStatus, number>(CAMERA_PHOTO_STATUSES.map((s) => [s, 0]));
        for (const r of rows) c.set(r.photo_status, (c.get(r.photo_status) ?? 0) + 1);
        return c;
    }, [rows]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return rows
            .filter((r) => filter === 'all' || r.photo_status === filter)
            .filter(
                (r) =>
                    !q ||
                    r.event_name.toLowerCase().includes(q) ||
                    (r.photographer_name ?? '').toLowerCase().includes(q),
            )
            .sort(
                (a, b) =>
                    (STATUS_ORDER.get(a.photo_status) ?? 0) - (STATUS_ORDER.get(b.photo_status) ?? 0) ||
                    b.start_date.localeCompare(a.start_date),
            );
    }, [rows, filter, query]);

    return (
        <Stack gap="md">
            <SimpleGrid cols={3} spacing="xs">
                {CAMERA_PHOTO_STATUSES.map((s) => (
                    <StatusTile
                        key={s}
                        status={s}
                        count={counts.get(s) ?? 0}
                        active={filter === s}
                        onClick={() => setFilter((f) => (f === s ? 'all' : s))}
                    />
                ))}
            </SimpleGrid>

            <TextInput
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
                placeholder="Zoek op evenement of fotograaf..."
                leftSection={<Search size={16} />}
            />

            <Text size="xs" c="dimmed">
                {filter === 'all'
                    ? `${visible.length} evenementen`
                    : `${visible.length} met status "${STATUS_LABEL.get(filter)}" · tik nogmaals op de tegel om alles te tonen`}
            </Text>

            {visible.length === 0 ? (
                <Text py="xl" ta="center" size="sm" fw={700} c="dimmed">
                    Geen evenementen gevonden voor dit filter.
                </Text>
            ) : (
                <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }} spacing="sm">
                    {visible.map((r) => (
                        <FotoStatusCard key={r.id} row={r} showToast={showToast} />
                    ))}
                </SimpleGrid>
            )}
        </Stack>
    );
}
