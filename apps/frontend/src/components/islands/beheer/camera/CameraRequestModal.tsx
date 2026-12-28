'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CalendarPlus, CheckCircle2, Link2, Save, Search, X } from 'lucide-react';
import {
    Alert,
    Badge,
    Box,
    Button,
    Group,
    Modal,
    Paper,
    SegmentedControl,
    Select,
    SimpleGrid,
    Stack,
    Text,
    Textarea,
    TextInput,
} from '@mantine/core';
import {
    CAMERA_PHOTO_STATUSES,
    CAMERA_PHOTO_STATUS_LABEL,
    CAMERA_REQUEST_STATUSES,
    scheduleCameraRequestSchema,
    type CameraBeheerRequest,
    type CameraMemberOption,
    type CameraPhotoStatus,
    type CameraPhotographerOption,
    type CameraRequestStatus,
    type CameraScheduleEventOption,
    type CameraScheduleEventSource,
} from '@salvemundi/validations/client';
import { formatDate } from '@/shared/lib/utils/date';
import { periodsOverlap } from '@/shared/lib/camera-period';
import { STATUS_LABEL } from '@/components/islands/camera/camera-utils';
import { CameraPeriodFields } from '@/components/islands/camera/CameraPeriodFields';
import {
    saveCameraRequestAction,
    scheduleCameraRequestAction,
    searchCameraMembersAction,
} from '@/server/actions/beheer/camera/beheer-camera.actions';

type FormInput = z.input<typeof scheduleCameraRequestSchema>;
type FormOutput = z.output<typeof scheduleCameraRequestSchema>;
type Toast = (message: string, type: 'success' | 'error') => void;

const CUSTOM_MOMENT = 'custom';

const SOURCE_GROUP_LABEL_MAP = new Map<CameraScheduleEventSource, string>([
    ['event', 'Activiteiten'],
    ['trip', 'Reizen'],
    ['pub_crawl', 'Kroegentocht'],
    ['intro', 'Intro'],
]);

const STATUS_LABEL_MAP = new Map<string, string>(Object.entries(STATUS_LABEL));
const PHOTO_STATUS_LABEL_MAP = new Map<string, string>(Object.entries(CAMERA_PHOTO_STATUS_LABEL));

function formatScheduleOptionLabel(opt: CameraScheduleEventOption): string {
    const suffix = opt.status === 'draft' ? ' - concept' : opt.status === 'scheduled' ? ' - gepland' : '';
    const dateRange =
        opt.end_date !== opt.start_date
            ? `${formatDate(opt.start_date, 'd MMM')} – ${formatDate(opt.end_date, 'd MMM yyyy')}`
            : formatDate(opt.start_date, 'd MMM yyyy');
    return `${opt.name} (${dateRange})${suffix}`;
}

interface Props {
    opened: boolean;
    onClose: () => void;
    request: CameraBeheerRequest | null;
    existingRequests: CameraBeheerRequest[];
    scheduleOptions: CameraScheduleEventOption[];
    photographers: CameraPhotographerOption[];
    showToast: Toast;
}

export default function CameraRequestModal({
    opened,
    onClose,
    request,
    existingRequests,
    scheduleOptions,
    photographers,
    showToast,
}: Props) {
    const router = useRouter();
    const isEdit = request !== null;
    const [isPending, startTransition] = useTransition();
    const [selectedSourceKey, setSelectedSourceKey] = useState<string>(CUSTOM_MOMENT);
    const [editStatus, setEditStatus] = useState<CameraRequestStatus>(request?.status ?? 'approved');
    const [photoStatus, setPhotoStatus] = useState<CameraPhotoStatus>(request?.photo_status ?? 'not_started');

    // Optionele aanvrager-zoeker (standaard ingelogde beheerder bij inplannen, of huidige aanvrager bij bewerken).
    const [selectedRequester, setSelectedRequester] = useState<CameraMemberOption | null>(null);
    const [requesterQuery, setRequesterQuery] = useState('');
    const [requesterResults, setRequesterResults] = useState<CameraMemberOption[]>([]);
    const [pickingRequester, setPickingRequester] = useState(false);

    const {
        register,
        control,
        handleSubmit,
        reset,
        setValue,
        setError,
        trigger,
        watch,
        formState: { errors },
    } = useForm<FormInput, unknown, FormOutput>({
        resolver: zodResolver(scheduleCameraRequestSchema),
        defaultValues: {
            event_id: null,
            event_name: '',
            start_date: '',
            start_time: '',
            end_date: '',
            end_time: '',
            requester_id: '',
            assigned_photographer_user_id: '',
            note_admin: '',
            status: 'approved',
        },
    });

    useEffect(() => {
        if (!opened) return;
        setPickingRequester(false);
        setRequesterQuery('');
        setRequesterResults([]);

        if (request) {
            const matchedOption = request.event_id
                ? scheduleOptions.find((o) => o.event_id === request.event_id)
                : undefined;
            setSelectedSourceKey(matchedOption?.key ?? CUSTOM_MOMENT);
            setEditStatus(request.status);
            setPhotoStatus(request.photo_status);
            setSelectedRequester({ id: request.requester_id, name: request.requester_name });
            reset({
                event_id: request.event_id,
                event_name: request.event_name,
                start_date: request.start_date,
                start_time: request.start_time ?? '',
                end_date: request.end_date,
                end_time: request.end_time ?? '',
                requester_id: request.requester_id,
                assigned_photographer_user_id:
                    request.assigned_photographer_user_id ?? request.proposed_photographer_user_id ?? '',
                note_admin: request.note_admin ?? '',
                status: request.status === 'requested' ? 'requested' : 'approved',
            });
        } else {
            setSelectedSourceKey(CUSTOM_MOMENT);
            setEditStatus('approved');
            setPhotoStatus('not_started');
            setSelectedRequester(null);
            reset({
                event_id: null,
                event_name: '',
                start_date: '',
                start_time: '',
                end_date: '',
                end_time: '',
                requester_id: '',
                assigned_photographer_user_id: '',
                note_admin: '',
                status: 'approved',
            });
        }
    }, [opened, request, scheduleOptions, reset]);

    const startDate = watch('start_date');
    const startTime = watch('start_time');
    const endDate = watch('end_date');
    const endTime = watch('end_time');
    const linkedEventId = watch('event_id');

    useEffect(() => {
        if (endDate) void trigger('end_date');
        if (endTime) void trigger('end_time');
    }, [startDate, startTime, endDate, endTime, trigger]);

    const groupedEventOptions = useMemo(() => {
        const groups: { group: string; items: { value: string; label: string }[] }[] = [
            {
                group: 'Los moment',
                items: [{ value: CUSTOM_MOMENT, label: 'Eigen / los moment (niet gekoppeld)' }],
            },
        ];
        const bySource = new Map<CameraScheduleEventSource, { value: string; label: string }[]>();
        for (const opt of scheduleOptions) {
            const list = bySource.get(opt.source) ?? [];
            list.push({ value: opt.key, label: formatScheduleOptionLabel(opt) });
            bySource.set(opt.source, list);
        }
        for (const source of ['event', 'trip', 'pub_crawl', 'intro'] as const) {
            const items = bySource.get(source);
            const groupLabel = SOURCE_GROUP_LABEL_MAP.get(source);
            if (items && items.length > 0 && groupLabel) {
                groups.push({ group: groupLabel, items });
            }
        }
        return groups;
    }, [scheduleOptions]);

    const photographerOptions = useMemo(() => {
        const opts = [
            { value: '', label: 'Nog niemand' },
            ...photographers.map((p) => ({ value: p.id, label: p.name })),
        ];
        if (
            request?.assigned_photographer_user_id &&
            !photographers.some((p) => p.id === request.assigned_photographer_user_id)
        ) {
            opts.push({
                value: request.assigned_photographer_user_id,
                label: `${request.assigned_photographer_name ?? 'Onbekend'} (geen teamlid meer)`,
            });
        }
        return opts;
    }, [photographers, request]);

    // Live overlap-check op basis van al geladen aanvragen (geen extra server-roundtrip nodig).
    const liveOverlaps = useMemo(() => {
        if (!startDate || !endDate || endDate < startDate) return null;
        const candidate = {
            start_date: startDate,
            start_time: startTime || null,
            end_date: endDate,
            end_time: endTime || null,
        };
        const clashes = existingRequests.filter(
            (r) =>
                r.id !== request?.id &&
                (r.status === 'approved' || r.status === 'requested') &&
                periodsOverlap(candidate, r),
        );
        return {
            approved: clashes.filter((c) => c.status === 'approved'),
            requested: clashes.filter((c) => c.status === 'requested'),
        };
    }, [startDate, startTime, endDate, endTime, existingRequests, request?.id]);

    const onSelectEvent = (key: string) => {
        setSelectedSourceKey(key);
        if (!key || key === CUSTOM_MOMENT) {
            setValue('event_id', null);
            return;
        }
        const opt = scheduleOptions.find((o) => o.key === key);
        if (!opt) return;
        setValue('event_id', opt.event_id);
        setValue('event_name', opt.name, { shouldValidate: true });
        setValue('start_date', opt.start_date, { shouldValidate: true });
        setValue('start_time', opt.start_time ?? '');
        setValue('end_date', opt.end_date, { shouldValidate: true });
        setValue('end_time', opt.end_time ?? '');
    };

    const onSearchRequester = (value: string) => {
        setRequesterQuery(value);
        if (value.trim().length < 2) {
            setRequesterResults([]);
            return;
        }
        void searchCameraMembersAction(value).then(setRequesterResults);
    };

    const onSubmit = (data: FormOutput) => {
        const approving = (request ? editStatus : data.status) === 'approved';
        if (approving && !data.assigned_photographer_user_id) {
            setError('assigned_photographer_user_id', {
                message: 'Kies wie de fotograaf is; dit is verplicht bij een goedgekeurde aanvraag.',
            });
            return;
        }
        startTransition(async () => {
            if (request) {
                const result = await saveCameraRequestAction({
                    id: request.id,
                    event_id: data.event_id,
                    event_name: data.event_name,
                    start_date: data.start_date,
                    start_time: data.start_time,
                    end_date: data.end_date,
                    end_time: data.end_time,
                    requester_id: selectedRequester?.id ?? request.requester_id,
                    status: editStatus,
                    photo_status: photoStatus,
                    assigned_photographer_user_id: data.assigned_photographer_user_id,
                    note_admin: data.note_admin,
                });
                if (result.success) {
                    showToast('Aanvraag bijgewerkt', 'success');
                    onClose();
                    router.refresh();
                } else {
                    showToast(result.error, 'error');
                }
                return;
            }

            const result = await scheduleCameraRequestAction({
                ...data,
                requester_id: selectedRequester?.id ?? null,
            });
            if (result.success) {
                showToast(
                    data.status === 'approved' ? 'Aanvraag ingepland en goedgekeurd' : 'Aanvraag ingepland',
                    'success',
                );
                onClose();
                router.refresh();
            } else {
                showToast(result.error, 'error');
            }
        });
    };

    const effectiveStatus = isEdit ? editStatus : watch('status');

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title={isEdit ? 'Aanvraag bewerken' : 'Aanvraag inplannen'}
            size="lg"
            centered
        >
            <Box component="form" onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate>
                <Stack gap="md">
                    <Stack gap={4}>
                        <Select
                            label="Koppel aan activiteit, reis, kroegentocht of intro"
                            value={selectedSourceKey}
                            onChange={(val) => onSelectEvent(val ?? CUSTOM_MOMENT)}
                            data={groupedEventOptions}
                            searchable
                            allowDeselect={false}
                            disabled={isPending}
                            leftSection={<Link2 size={14} />}
                        />
                        {typeof linkedEventId === 'number' && linkedEventId > 0 && (
                            <Group gap="xs">
                                <Badge size="xs" color="brand" variant="light">
                                    Gekoppeld aan website-activiteit #{linkedEventId}
                                </Badge>
                            </Group>
                        )}
                    </Stack>

                    <TextInput
                        label="Naam activiteit / moment"
                        required
                        maxLength={255}
                        placeholder="Bijv. Sintercantus, Reis, Kroegentocht of eigen moment"
                        error={errors.event_name?.message}
                        disabled={isPending}
                        {...register('event_name')}
                    />

                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                        <CameraPeriodFields
                            startDate={startDate}
                            startTime={startTime ?? ''}
                            endDate={endDate}
                            endTime={endTime ?? ''}
                            onStartDateChange={(val) => {
                                setValue('start_date', val, { shouldValidate: true });
                                if (val && (!endDate || endDate < val)) {
                                    setValue('end_date', val, { shouldValidate: true });
                                }
                            }}
                            onStartTimeChange={(val) => setValue('start_time', val, { shouldValidate: true })}
                            onEndDateChange={(val) => setValue('end_date', val, { shouldValidate: true })}
                            onEndTimeChange={(val) => setValue('end_time', val, { shouldValidate: true })}
                            errors={{
                                start_date: errors.start_date?.message,
                                start_time: errors.start_time?.message,
                                end_date: errors.end_date?.message,
                                end_time: errors.end_time?.message,
                            }}
                            disabled={isPending}
                        />
                    </SimpleGrid>

                    {liveOverlaps && (
                        liveOverlaps.approved.length > 0 ? (
                            <Alert color="error" icon={<AlertTriangle size={16} />}>
                                Overlap met goedgekeurde aanvraag:{' '}
                                {liveOverlaps.approved.map((c) => c.event_name).join(', ')}.
                            </Alert>
                        ) : liveOverlaps.requested.length > 0 ? (
                            <Alert color="accent" icon={<AlertTriangle size={16} />}>
                                Let op: er staat al een openstaande aanvraag in deze periode (
                                {liveOverlaps.requested.map((c) => c.event_name).join(', ')}).
                            </Alert>
                        ) : (
                            <Alert color="success" icon={<CheckCircle2 size={16} />}>
                                De camera is vrij in deze periode.
                            </Alert>
                        )
                    )}

                    <Paper withBorder p="sm">
                        <Stack gap="xs">
                            <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                                <Text size="xs" fw={600}>
                                    Aanvrager:{' '}
                                    <Text span fw={700} c="brand">
                                        {selectedRequester ? selectedRequester.name : 'Jijzelf (ingelogde beheerder)'}
                                    </Text>
                                </Text>
                                <Group gap="xs">
                                    {!isEdit && selectedRequester && (
                                        <Button
                                            type="button"
                                            size="compact-xs"
                                            variant="default"
                                            onClick={() => setSelectedRequester(null)}
                                            leftSection={<X size={12} />}
                                            disabled={isPending}
                                        >
                                            Reset
                                        </Button>
                                    )}
                                    <Button
                                        type="button"
                                        size="compact-xs"
                                        variant="light"
                                        onClick={() => {
                                            setPickingRequester((v) => !v);
                                            setRequesterQuery('');
                                            setRequesterResults([]);
                                        }}
                                        leftSection={<Search size={12} />}
                                        disabled={isPending}
                                    >
                                        {pickingRequester ? 'Sluiten' : 'Ander lid kiezen'}
                                    </Button>
                                </Group>
                            </Group>

                            {pickingRequester && (
                                <Stack gap="xs">
                                    <TextInput
                                        size="xs"
                                        value={requesterQuery}
                                        onChange={(e) => onSearchRequester(e.currentTarget.value)}
                                        placeholder="Zoek een actief lid op voor- of achternaam..."
                                        disabled={isPending}
                                    />
                                    {requesterResults.length > 0 && (
                                        <Stack gap={4}>
                                            {requesterResults.map((member) => (
                                                <Button
                                                    key={member.id}
                                                    type="button"
                                                    size="xs"
                                                    variant="light"
                                                    justify="flex-start"
                                                    fullWidth
                                                    onClick={() => {
                                                        setSelectedRequester(member);
                                                        setPickingRequester(false);
                                                        setRequesterQuery('');
                                                        setRequesterResults([]);
                                                    }}
                                                >
                                                    {member.name}
                                                </Button>
                                            ))}
                                        </Stack>
                                    )}
                                </Stack>
                            )}
                        </Stack>
                    </Paper>

                    <Controller
                        name="assigned_photographer_user_id"
                        control={control}
                        render={({ field }) => (
                            <Select
                                label="Toegewezen fotograaf (Camera-team)"
                                description="Verplicht bij goedkeuren. Bij toewijzing ontvangt de fotograaf automatisch een e-mail."
                                withAsterisk={effectiveStatus === 'approved'}
                                data={photographerOptions}
                                value={field.value ?? ''}
                                onChange={(val) => field.onChange(val ?? '')}
                                error={errors.assigned_photographer_user_id?.message}
                                searchable
                                allowDeselect={false}
                                disabled={isPending}
                            />
                        )}
                    />

                    <SimpleGrid cols={{ base: 1, sm: effectiveStatus === 'approved' ? 2 : 1 }} spacing="sm">
                        {isEdit ? (
                            <Select
                                label="Status"
                                value={editStatus}
                                onChange={(val) => {
                                    if (val) setEditStatus(val as CameraRequestStatus);
                                }}
                                data={CAMERA_REQUEST_STATUSES.map((st) => ({
                                    value: st,
                                    label: STATUS_LABEL_MAP.get(st) ?? st,
                                }))}
                                allowDeselect={false}
                                disabled={isPending}
                            />
                        ) : (
                            <Stack gap={4}>
                                <Text size="sm" fw={500}>Status bij opslaan</Text>
                                <Controller
                                    name="status"
                                    control={control}
                                    render={({ field }) => (
                                        <SegmentedControl
                                            value={field.value ?? 'approved'}
                                            onChange={(val) => field.onChange(val)}
                                            disabled={isPending}
                                            data={[
                                                { value: 'approved', label: 'Direct goedgekeurd' },
                                                { value: 'requested', label: 'Te beoordelen' },
                                            ]}
                                        />
                                    )}
                                />
                            </Stack>
                        )}

                        {effectiveStatus === 'approved' && (
                            <Select
                                label="Foto's verwerken"
                                value={photoStatus}
                                onChange={(val) => {
                                    if (val) setPhotoStatus(val as CameraPhotoStatus);
                                }}
                                data={CAMERA_PHOTO_STATUSES.map((st) => ({
                                    value: st,
                                    label: PHOTO_STATUS_LABEL_MAP.get(st) ?? st,
                                }))}
                                allowDeselect={false}
                                disabled={isPending}
                            />
                        )}
                    </SimpleGrid>

                    <Textarea
                        label="Opmerking beheer (optioneel)"
                        rows={3}
                        maxLength={500}
                        placeholder="Bijv. afspraken over ophalen of foto-aanlevering"
                        error={errors.note_admin?.message}
                        disabled={isPending}
                        {...register('note_admin')}
                    />

                    <Group justify="flex-end" gap="xs" pt="xs">
                        <Button type="button" variant="default" onClick={onClose} disabled={isPending}>
                            Annuleren
                        </Button>
                        <Button
                            type="submit"
                            loading={isPending}
                            leftSection={isEdit ? <Save size={16} /> : <CalendarPlus size={16} />}
                        >
                            {isEdit ? 'Wijzigingen opslaan' : 'Inplannen'}
                        </Button>
                    </Group>
                </Stack>
            </Box>
        </Modal>
    );
}
