'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import {
    Badge,
    Group,
    Paper,
    SegmentedControl,
    Select,
    SimpleGrid,
    Stack,
    Table,
    Text,
    TextInput,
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

const STATUS_COLOR = new Map<CameraPhotoStatus, string>([
    ['not_started', 'error'],
    ['editing', 'accent'],
    ['done', 'success'],
]);
const STATUS_LABEL = new Map<CameraPhotoStatus, string>(
    CAMERA_PHOTO_STATUSES.map((s) => [s, CAMERA_PHOTO_STATUS_LABEL[s as keyof typeof CAMERA_PHOTO_STATUS_LABEL]]),
);
const STATUS_ORDER = new Map<CameraPhotoStatus, number>(CAMERA_PHOTO_STATUSES.map((s, i) => [s, i]));

const STATUS_OPTIONS = CAMERA_PHOTO_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL.get(s) ?? s }));

function formatPeriod(row: FotoStatusRow): string {
    return row.start_date === row.end_date
        ? formatDate(row.start_date, 'd MMM yyyy')
        : `${formatDate(row.start_date, 'd MMM')} – ${formatDate(row.end_date, 'd MMM yyyy')}`;
}

function StatusSelect({ row, onSaved }: { row: FotoStatusRow; onSaved: (msg: string, type: 'success' | 'error') => void }) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [value, setValue] = useState<CameraPhotoStatus>(row.photo_status);

    const change = (next: string | null) => {
        if (!next || next === value) return;
        const previous = value;
        setValue(next as CameraPhotoStatus);
        startTransition(async () => {
            const result = await setCameraPhotoStatusAction({ id: row.id, photo_status: next });
            if (result.success) {
                onSaved(`Foto-status van ${row.event_name} bijgewerkt`, 'success');
                router.refresh();
            } else {
                setValue(previous);
                onSaved(result.error, 'error');
            }
        });
    };

    return (
        <Select
            size="xs"
            data={STATUS_OPTIONS}
            value={value}
            onChange={change}
            disabled={isPending}
            allowDeselect={false}
            aria-label={`Foto-status van ${row.event_name}`}
            w={170}
        />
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
        <Stack gap="lg">
            <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                {CAMERA_PHOTO_STATUSES.map((s) => (
                    <Paper key={s} withBorder p="sm">
                        <Text size="xs" c="dimmed" fw={600}>{STATUS_LABEL.get(s)}</Text>
                        <Text size="xl" fw={700} c={STATUS_COLOR.get(s)}>{counts.get(s) ?? 0}</Text>
                    </Paper>
                ))}
            </SimpleGrid>

            <Group justify="space-between" wrap="wrap" gap="sm">
                <SegmentedControl
                    size="xs"
                    value={filter}
                    onChange={(val) => setFilter(val as Filter)}
                    data={[
                        { value: 'all', label: `Alle (${rows.length})` },
                        ...CAMERA_PHOTO_STATUSES.map((s) => ({
                            value: s,
                            label: `${STATUS_LABEL.get(s)} (${counts.get(s) ?? 0})`,
                        })),
                    ]}
                />
                <TextInput
                    size="xs"
                    value={query}
                    onChange={(e) => setQuery(e.currentTarget.value)}
                    placeholder="Zoek op evenement of fotograaf..."
                    leftSection={<Search size={14} />}
                    miw={240}
                />
            </Group>

            {visible.length === 0 ? (
                <Text py="xl" ta="center" size="sm" fw={700} c="dimmed">
                    Geen evenementen gevonden voor dit filter.
                </Text>
            ) : (
                <Table.ScrollContainer minWidth={640}>
                    <Table verticalSpacing="sm" highlightOnHover>
                        <Table.Thead>
                            <Table.Tr>
                                <Table.Th>Evenement</Table.Th>
                                <Table.Th>Datum</Table.Th>
                                <Table.Th>Fotograaf</Table.Th>
                                <Table.Th>Foto&apos;s</Table.Th>
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {visible.map((r) => (
                                <Table.Tr key={r.id}>
                                    <Table.Td>
                                        <Group gap="xs" wrap="nowrap">
                                            {r.event_id ? (
                                                <Text size="sm" fw={700} component={Link} href={`/activiteiten/${r.event_id}`}>
                                                    {r.event_name}
                                                </Text>
                                            ) : (
                                                <Text size="sm" fw={700}>{r.event_name}</Text>
                                            )}
                                            <Badge size="xs" color={STATUS_COLOR.get(r.photo_status)} variant="light">
                                                {STATUS_LABEL.get(r.photo_status)}
                                            </Badge>
                                        </Group>
                                    </Table.Td>
                                    <Table.Td>
                                        <Text size="xs">{formatPeriod(r)}</Text>
                                    </Table.Td>
                                    <Table.Td>
                                        <Text size="xs" c={r.photographer_name ? undefined : 'dimmed'}>
                                            {r.photographer_name ?? 'Geen fotograaf'}
                                        </Text>
                                    </Table.Td>
                                    <Table.Td>
                                        <StatusSelect row={r} onSaved={showToast} />
                                    </Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                </Table.ScrollContainer>
            )}
        </Stack>
    );
}
