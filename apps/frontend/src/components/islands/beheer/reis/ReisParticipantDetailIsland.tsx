'use client';

import { useState, useTransition, useActionState, useEffect, useRef } from 'react';
import {
    Save,
    Trash,
    ArrowLeft,
    CheckCircle2,
    Shield,
    User,
    CreditCard,
    BedDouble,
    Bus,
    Mail,
    AlertCircle,
} from 'lucide-react';
import Link from '@/components/ui/Link';
import {
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Container,
    Divider,
    Grid,
    Group,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    ThemeIcon,
} from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ConfirmModal } from '@/shared/ui/ConfirmModal';
import {
    updateTripSignup,
    deleteTripSignup,
    updateSignupActivities,
} from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { sendPaymentEmail } from '@/server/actions/beheer/reis/beheer-reis-mail.actions';
import type { Trip, TripSignup, TripActivity } from '@salvemundi/validations';
import { useRouter } from 'next/navigation';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { safeConsoleError } from '@/server/utils/logger';
import {
    buildBeheerReisHref,
    getPaymentStatus,
    getStatusBadge,
    getStatusChangeConfirmMessage,
    shouldConfirmStatusChange,
} from '@/lib/reis/trip-beheer.utils';
import ReisSignupForm from './ReisSignupForm';
import ReisSignupActivities from './ReisSignupActivities';

const calculateAge = (dateOfBirth: string): number => {
    const dob = new Date(dateOfBirth);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
        age--;
    }
    return age;
};

const formatDateTime = (date: Date): string =>
    new Intl.DateTimeFormat('nl-NL', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(date);

interface ReisParticipantDetailIslandProps {
    initialSignup: TripSignup;
    trip: Trip | null;
    backTripId: number;
    allActivities: TripActivity[];
    initialSelectedActivities: number[];
    assignedRoomName: string | null;
    assignedBusName: string | null;
}

interface ActionState {
    success: boolean;
    error?: string;
    fieldErrors?: Record<string, string[] | undefined>;
    initialData?: Record<
        string,
        FormDataEntryValue | FormDataEntryValue[] | boolean | number | null | undefined
    >;
}

type ConfirmActionState =
    | { type: 'delete' }
    | { type: 'status_save'; nextStatus: string }
    | { type: 'payment_email'; paymentType: 'deposit' | 'final'; message: string };

export default function ReisParticipantDetailIsland({
    initialSignup,
    trip,
    backTripId,
    allActivities,
    initialSelectedActivities,
    assignedRoomName,
    assignedBusName,
}: ReisParticipantDetailIslandProps) {
    const router = useRouter();
    const { showToast } = useBeheerToast();
    const formRef = useRef<HTMLFormElement>(null);
    const skipStatusConfirmRef = useRef(false);
    const lastHandledStateRef = useRef<ActionState | null>(null);

    const [isPending, startTransition] = useTransition();
    const [state, formAction, isSaving] = useActionState<ActionState | null, FormData>(
        updateTripSignup,
        null
    );
    const [selectedStatus, setSelectedStatus] = useState<string>(initialSignup.status);
    const [selectedActivities, setSelectedActivities] = useState<number[]>(
        initialSelectedActivities
    );
    const [isUpdatingActivities, setIsUpdatingActivities] = useState(false);
    const [sendingPaymentType, setSendingPaymentType] = useState<'deposit' | 'final' | null>(null);
    const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);

    const backHref = buildBeheerReisHref('/beheer/reis', backTripId);

    useEffect(() => {
        if (!state || isSaving || state === lastHandledStateRef.current) return;
        lastHandledStateRef.current = state;
        if (state.success) {
            showToast('Deelnemer details succesvol bijgewerkt', 'success');
            router.refresh();
        } else if (state.error) {
            showToast(state.error, 'error');
        }
    }, [state, isSaving, showToast, router]);

    const toggleActivity = (id: number) => {
        setSelectedActivities((prev) =>
            prev.includes(id) ? prev.filter((aid) => aid !== id) : [...prev, id]
        );
    };

    const handleUpdateActivities = async () => {
        setIsUpdatingActivities(true);
        try {
            const res = await updateSignupActivities(initialSignup.id, selectedActivities);
            if (!res.success) {
                showToast(res.error || 'Fout bij het bijwerken van activiteiten', 'error');
            } else {
                showToast('Activiteiten succesvol bijgewerkt', 'success');
                router.refresh();
            }
        } catch (error) {
            safeConsoleError('[ReisParticipantDetailIsland.tsx][handleUpdateActivities] ', error);
            showToast('Geen verbinding met de server', 'error');
        } finally {
            setIsUpdatingActivities(false);
        }
    };

    const executeDelete = () => {
        startTransition(async () => {
            try {
                const res = await deleteTripSignup(initialSignup.id);
                if (res.success) {
                    showToast('Deelnemer verwijderd', 'success');
                    router.push(backHref);
                } else {
                    showToast(res.error || 'Verwijderen mislukt', 'error');
                }
            } catch (error) {
                safeConsoleError('[ReisParticipantDetailIsland.tsx][executeDelete] ', error);
                showToast('Er is een onverwachte fout opgetreden', 'error');
            }
        });
    };

    const executeSendPaymentEmail = async (paymentType: 'deposit' | 'final') => {
        if (!trip) return;
        setSendingPaymentType(paymentType);
        try {
            const res = await sendPaymentEmail(initialSignup.id, trip.id, paymentType);
            if (res.success) {
                showToast(
                    `${paymentType === 'deposit' ? 'Aanbetalingsverzoek' : 'Restbetalingsverzoek'} verzonden naar ${initialSignup.email}`,
                    'success'
                );
                router.refresh();
            } else {
                showToast(res.error || 'Fout bij verzenden betaalverzoek', 'error');
            }
        } catch (error) {
            safeConsoleError('[ReisParticipantDetailIsland.tsx][executeSendPaymentEmail] ', error);
            showToast('Fout bij verzenden betaalverzoek', 'error');
        } finally {
            setSendingPaymentType(null);
        }
    };

    const requestPaymentEmail = (paymentType: 'deposit' | 'final') => {
        if (paymentType === 'deposit' && initialSignup.deposit_paid) {
            setConfirmAction({
                type: 'payment_email',
                paymentType,
                message:
                    'Deze deelnemer heeft de aanbetaling al voldaan. Wil je toch opnieuw een aanbetalingsverzoek sturen?',
            });
            return;
        }
        if (paymentType === 'final') {
            if (!initialSignup.deposit_paid) {
                showToast(
                    'Aanbetaling nog niet voldaan. Stuur eerst een aanbetalingsverzoek.',
                    'error'
                );
                return;
            }
            if (initialSignup.full_payment_paid) {
                setConfirmAction({
                    type: 'payment_email',
                    paymentType,
                    message:
                        'Deze deelnemer heeft al volledig betaald. Wil je toch opnieuw een restbetalingsverzoek sturen?',
                });
                return;
            }
        }
        void executeSendPaymentEmail(paymentType);
    };

    const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
        if (skipStatusConfirmRef.current) {
            skipStatusConfirmRef.current = false;
            return;
        }
        if (shouldConfirmStatusChange(initialSignup.status, selectedStatus)) {
            e.preventDefault();
            setConfirmAction({ type: 'status_save', nextStatus: selectedStatus });
        }
    };

    const handleConfirmModal = () => {
        if (!confirmAction) return;
        const current = confirmAction;
        setConfirmAction(null);

        if (current.type === 'delete') {
            executeDelete();
        } else if (current.type === 'status_save') {
            skipStatusConfirmRef.current = true;
            formRef.current?.requestSubmit();
        } else {
            void executeSendPaymentEmail(current.paymentType);
        }
    };

    const age = initialSignup.date_of_birth ? calculateAge(initialSignup.date_of_birth) : '?';
    const statusBadge = getStatusBadge(initialSignup.status);
    const paymentStatus = getPaymentStatus(initialSignup);

    const beheerStats = [
        {
            label: 'Status',
            value: statusBadge.label,
            color: statusBadge.color,
            icon: CheckCircle2,
        },
        { label: 'Leeftijd', value: `${age} jaar`, color: undefined, icon: User },
        {
            label: 'Betaling',
            value: paymentStatus.label,
            color: paymentStatus.color,
            icon: CreditCard,
        },
        {
            label: 'Rol',
            value: initialSignup.role === 'crew' ? 'Crew' : 'Reiziger',
            color: undefined,
            icon: Shield,
        },
    ];

    const confirmTitle =
        confirmAction?.type === 'delete'
            ? 'Deelnemer verwijderen'
            : confirmAction?.type === 'status_save'
              ? 'Status wijzigen'
              : 'Betaalverzoek opnieuw versturen';
    const confirmMessage =
        confirmAction?.type === 'delete'
            ? `Weet je zeker dat je ${initialSignup.first_name} ${initialSignup.last_name} wilt verwijderen? Dit kan niet ongedaan worden gemaakt.`
            : confirmAction?.type === 'status_save'
              ? getStatusChangeConfirmMessage(confirmAction.nextStatus)
              : (confirmAction?.message ?? '');

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={`${initialSignup.first_name} ${initialSignup.last_name}`}
                    subtitle={`Deelnemer bij ${trip?.name || 'de reis'}`}
                    backHref={backHref}
                    actions={
                        <Button
                            type="button"
                            color="error"
                            variant="light"
                            loading={isPending}
                            leftSection={<Trash size={16} />}
                            onClick={() => setConfirmAction({ type: 'delete' })}
                        >
                            Verwijderen
                        </Button>
                    }
                />

                <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="md">
                    {beheerStats.map((stat) => (
                        <Card key={stat.label} withBorder p="md">
                            <Group gap="xs">
                                <ThemeIcon size="sm">
                                    <stat.icon size={14} />
                                </ThemeIcon>
                                <Text size="xs" fw={600} c="dimmed">
                                    {stat.label}
                                </Text>
                            </Group>
                            {stat.color ? (
                                <Badge color={stat.color} mt={8} size="md">
                                    {stat.value}
                                </Badge>
                            ) : (
                                <Text size="lg" fw={700} mt={4}>
                                    {stat.value}
                                </Text>
                            )}
                        </Card>
                    ))}
                </SimpleGrid>

                {state?.error && (
                    <Alert color="error" icon={<AlertCircle size={16} />} title="Opslaan mislukt">
                        {state.error}
                    </Alert>
                )}

                <Box component="form" ref={formRef} action={formAction} onSubmit={handleFormSubmit}>
                    <TextInput display="none" name="id" value={String(initialSignup.id)} readOnly />
                    <Grid gap="lg" align="flex-start">
                        <Grid.Col span={{ base: 12, lg: 8 }}>
                            <ReisSignupForm
                                key={`${initialSignup.id}-${initialSignup.role}`}
                                signup={initialSignup}
                                initialData={state?.initialData}
                                isBusTrip={!!trip?.is_bus_trip}
                                selectedStatus={selectedStatus}
                                onStatusChange={setSelectedStatus}
                            />
                        </Grid.Col>

                        <Grid.Col span={{ base: 12, lg: 4 }}>
                            <Stack gap="lg">
                                <Card withBorder p="lg">
                                    <Stack gap="sm">
                                        <Button
                                            type="submit"
                                            size="md"
                                            fullWidth
                                            loading={isSaving}
                                            leftSection={<Save size={18} />}
                                        >
                                            Gegevens Opslaan
                                        </Button>
                                        <Button
                                            component={Link}
                                            href={backHref}
                                            variant="outline"
                                            size="sm"
                                            fullWidth
                                            leftSection={<ArrowLeft size={16} />}
                                        >
                                            Terug naar overzicht
                                        </Button>
                                    </Stack>
                                </Card>

                                {trip && (
                                    <Card withBorder p="lg">
                                        <Stack gap="sm">
                                            <Text size="sm" fw={700} c="brand">
                                                Betaalverzoeken
                                            </Text>
                                            <Divider />
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant="light"
                                                color={initialSignup.deposit_email_sent ? 'success' : 'brand'}
                                                leftSection={<Mail size={14} />}
                                                loading={sendingPaymentType === 'deposit'}
                                                disabled={sendingPaymentType !== null}
                                                onClick={() => requestPaymentEmail('deposit')}
                                            >
                                                {initialSignup.deposit_email_sent
                                                    ? 'Aanbetaling opnieuw mailen'
                                                    : 'Aanbetaling mailen'}
                                            </Button>
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant="light"
                                                color="success"
                                                leftSection={<Mail size={14} />}
                                                loading={sendingPaymentType === 'final'}
                                                disabled={
                                                    sendingPaymentType !== null ||
                                                    !trip.allow_final_payments
                                                }
                                                onClick={() => requestPaymentEmail('final')}
                                            >
                                                {initialSignup.final_email_sent
                                                    ? 'Restbetaling opnieuw mailen'
                                                    : 'Restbetaling mailen'}
                                            </Button>
                                        </Stack>
                                    </Card>
                                )}

                                <ReisSignupActivities
                                    allActivities={allActivities}
                                    selectedActivities={selectedActivities}
                                    onToggleActivity={toggleActivity}
                                    onUpdate={() => {
                                        void handleUpdateActivities();
                                    }}
                                    isUpdating={isUpdatingActivities}
                                />

                                <Card withBorder p="lg">
                                    <Stack gap="md">
                                        <Group justify="space-between" align="center">
                                            <Text size="sm" fw={700} c="brand">
                                                Kamer- &amp; busindeling
                                            </Text>
                                            {initialSignup.trip_id && (
                                                <Button
                                                    component={Link}
                                                    href={buildBeheerReisHref(
                                                        '/beheer/reis/indeling',
                                                        initialSignup.trip_id
                                                    )}
                                                    size="xs"
                                                    variant="light"
                                                >
                                                    Beheren
                                                </Button>
                                            )}
                                        </Group>
                                        <Divider />
                                        <Group justify="space-between">
                                            <Group gap="xs">
                                                <BedDouble size={14} />
                                                <Text size="sm" fw={600} c="dimmed">
                                                    Hostelkamer
                                                </Text>
                                            </Group>
                                            <Text
                                                size="sm"
                                                fw={600}
                                                c={assignedRoomName ? undefined : 'dimmed'}
                                            >
                                                {assignedRoomName ?? 'Niet ingedeeld'}
                                            </Text>
                                        </Group>
                                        {trip?.is_bus_trip && (
                                            <>
                                                <Divider />
                                                <Group justify="space-between">
                                                    <Group gap="xs">
                                                        <Bus size={14} />
                                                        <Text size="sm" fw={600} c="dimmed">
                                                            Bus
                                                        </Text>
                                                    </Group>
                                                    <Text
                                                        size="sm"
                                                        fw={600}
                                                        c={assignedBusName ? undefined : 'dimmed'}
                                                    >
                                                        {assignedBusName ?? 'Niet ingedeeld'}
                                                    </Text>
                                                </Group>
                                            </>
                                        )}
                                    </Stack>
                                </Card>

                                <Card withBorder p="lg">
                                    <Stack gap="sm">
                                        <Group justify="space-between">
                                            <Text size="xs" fw={600} c="dimmed">
                                                Aangemeld op
                                            </Text>
                                            <Text size="xs" fw={600}>
                                                {initialSignup.created_at
                                                    ? formatDateTime(
                                                          new Date(initialSignup.created_at)
                                                      )
                                                    : '-'}
                                            </Text>
                                        </Group>
                                        <Divider />
                                        <Group justify="space-between">
                                            <Text size="xs" fw={600} c="dimmed">
                                                Deelnemer ID
                                            </Text>
                                            <Text size="xs" fw={600}>
                                                #{initialSignup.id}
                                            </Text>
                                        </Group>
                                    </Stack>
                                </Card>
                            </Stack>
                        </Grid.Col>
                    </Grid>
                </Box>
            </Stack>

            <ConfirmModal
                opened={confirmAction !== null}
                onClose={() => setConfirmAction(null)}
                onConfirm={handleConfirmModal}
                title={confirmTitle}
                message={confirmMessage}
                confirmLabel={
                    confirmAction?.type === 'delete'
                        ? 'Verwijderen'
                        : confirmAction?.type === 'status_save'
                          ? 'Opslaan'
                          : 'Versturen'
                }
                confirmColor={
                    confirmAction?.type === 'delete'
                        ? 'error'
                        : confirmAction?.type === 'status_save'
                          ? 'accent'
                          : 'brand'
                }
                loading={isPending || sendingPaymentType !== null}
            />
        </Container>
    );
}
