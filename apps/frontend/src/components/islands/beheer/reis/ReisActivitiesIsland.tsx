'use client';

import { useState, useTransition, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Layers, Plus } from 'lucide-react';
import {
    Button,
    Container,
    Group,
    Paper,
    SimpleGrid,
    Stack,
    Text,
} from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ConfirmModal } from '@/shared/ui/ConfirmModal';
import BeheerReisSwitcher, { ArchivedTripBanner } from '@/components/ui/beheer/BeheerReisSwitcher';
import {
    deleteTripActivity,
    createTripActivity,
    updateTripActivity,
} from '@/server/actions/beheer/reis/beheer-reis-activities.actions';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import ReisActivityCard from './ReisActivityCard';
import ReisActivityForm from './ReisActivityForm';
import ReisActivitySignupsModal, { type Signup } from './ReisActivitySignupsModal';
import type { Trip, TripActivity } from '@salvemundi/validations';
import type { ActivityOption } from '@/lib/reis';
import { buildBeheerReisHref, type BeheerTripSummary } from '@/lib/reis/trip-beheer.utils';

interface ActivityActionResponse {
    success: boolean;
    error?: string;
    fieldErrors?: Record<string, string[] | undefined>;
    initialData?: Partial<TripActivity>;
}

interface Props {
    initialTrips: Trip[];
    activeTrip: Trip;
    isArchived: boolean;
    defaultActiveTrip: BeheerTripSummary | null;
    initialActivities: TripActivity[];
    initialSignupsByActivity: Record<number, Signup[]>;
}

export default function ReisActivitiesIsland({
    initialTrips,
    activeTrip,
    isArchived,
    defaultActiveTrip,
    initialActivities,
    initialSignupsByActivity,
}: Props) {
    const router = useRouter();
    const { showToast } = useBeheerToast();
    const [activities, setActivities] = useState<TripActivity[]>(initialActivities);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, startDeleteTransition] = useTransition();
    const [editingActivity, setEditingActivity] = useState<Partial<TripActivity> | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [formFieldErrors, setFormFieldErrors] = useState<Record<string, string[] | undefined>>({});
    const [viewingSignupsId, setViewingSignupsId] = useState<number | null>(null);
    const [deleteActivityId, setDeleteActivityId] = useState<number | null>(null);

    const signupsByActivity = useMemo(
        () =>
            new Map<number, Signup[]>(
                Object.entries(initialSignupsByActivity).map(([key, value]) => [Number(key), value])
            ),
        [initialSignupsByActivity]
    );

    useEffect(() => {
        setActivities(initialActivities);
    }, [initialActivities]);

    const handleSave = async (formData: FormData, options: ActivityOption[]) => {
        setIsSaving(true);
        setFormError(null);
        setFormFieldErrors({});
        try {
            formData.set('options', JSON.stringify(options));

            let res: ActivityActionResponse;
            if (editingActivity?.id) {
                formData.set('id', editingActivity.id.toString());
                res = (await updateTripActivity(formData)) as ActivityActionResponse;
            } else {
                formData.set('trip_id', activeTrip.id.toString());
                res = (await createTripActivity(formData)) as ActivityActionResponse;
            }

            if (res.success) {
                showToast(
                    editingActivity?.id ? 'Activiteit bijgewerkt' : 'Activiteit aangemaakt',
                    'success'
                );
                setEditingActivity(null);
                setFormError(null);
                setFormFieldErrors({});
                router.refresh();
            } else {
                const message = res.error || 'Fout bij opslaan';
                setFormError(message);
                setFormFieldErrors(res.fieldErrors ?? {});
                showToast(message, 'error');
                if (res.initialData) {
                    setEditingActivity((prev) => ({ ...prev, ...res.initialData }));
                }
            }
        } finally {
            setIsSaving(false);
        }
    };

    const handleConfirmDelete = () => {
        if (deleteActivityId === null) return;
        const targetId = deleteActivityId;

        startDeleteTransition(async () => {
            const res = await deleteTripActivity(targetId);
            setDeleteActivityId(null);
            if (res.success) {
                setActivities((prev) => prev.filter((a) => a.id !== targetId));
                showToast('Activiteit verwijderd', 'success');
                router.refresh();
            } else {
                showToast(res.error || 'Verwijderen mislukt', 'error');
            }
        });
    };

    const activityPendingDelete =
        deleteActivityId !== null
            ? activities.find((a) => a.id === deleteActivityId) ?? null
            : null;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                {!editingActivity && (
                    <PageHeader
                        title={`Reis Activiteiten - ${activeTrip.name || 'Onbekende reis'}`}
                        subtitle="Beheer activiteiten en inschrijvingen per activiteit"
                        backHref={buildBeheerReisHref('/beheer/reis', activeTrip.id)}
                        actions={
                            <Group gap="xs" wrap="wrap">
                                <BeheerReisSwitcher
                                    trips={initialTrips}
                                    activeTripId={activeTrip.id}
                                />
                                <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                        setFormError(null);
                                        setFormFieldErrors({});
                                        setEditingActivity({});
                                    }}
                                    leftSection={<Plus size={16} />}
                                >
                                    Nieuwe Activiteit
                                </Button>
                            </Group>
                        }
                    />
                )}

                {!editingActivity && isArchived && (
                    <ArchivedTripBanner trip={activeTrip} defaultActiveTrip={defaultActiveTrip} />
                )}

                {editingActivity && (
                    <ReisActivityForm
                        activity={editingActivity}
                        onSave={handleSave}
                        onCancel={() => {
                            setEditingActivity(null);
                            setFormError(null);
                            setFormFieldErrors({});
                        }}
                        pending={isSaving}
                        error={formError}
                        fieldErrors={formFieldErrors}
                    />
                )}

                {activities.length === 0 && !editingActivity ? (
                    <Paper
                        withBorder
                        py={80}
                        style={{ borderStyle: 'dashed' }}
                        ta="center"
                    >
                        <Stack align="center" gap="sm">
                            <Text span c="dimmed" lh={1}>
                                <Layers size={40} />
                            </Text>
                            <Text size="md" fw={600} c="dimmed">
                                Nog geen activiteiten voor deze reis
                            </Text>
                        </Stack>
                    </Paper>
                ) : (
                    !editingActivity && (
                        <SimpleGrid cols={{ base: 1, md: 2, lg: 3 }} spacing="lg">
                            {activities.map((activity) => (
                                <ReisActivityCard
                                    key={activity.id}
                                    activity={activity}
                                    onEdit={(act) => {
                                        setFormError(null);
                                        setFormFieldErrors({});
                                        setEditingActivity(act);
                                    }}
                                    onDelete={(id) => setDeleteActivityId(id)}
                                    onViewSignups={setViewingSignupsId}
                                />
                            ))}
                        </SimpleGrid>
                    )
                )}

                {viewingSignupsId && (
                    <ReisActivitySignupsModal
                        activityName={
                            activities.find((a) => a.id === viewingSignupsId)?.name || ''
                        }
                        options={activities.find((a) => a.id === viewingSignupsId)?.options}
                        signups={signupsByActivity.get(viewingSignupsId) ?? []}
                        loading={false}
                        onClose={() => setViewingSignupsId(null)}
                    />
                )}
            </Stack>

            <ConfirmModal
                opened={deleteActivityId !== null}
                onClose={() => setDeleteActivityId(null)}
                onConfirm={handleConfirmDelete}
                title="Activiteit verwijderen"
                message={`Weet je zeker dat je "${activityPendingDelete?.name || 'deze activiteit'}" wilt verwijderen?`}
                confirmLabel="Verwijderen"
                confirmColor="error"
                loading={isDeleting}
            />
        </Container>
    );
}
