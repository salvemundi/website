'use client';

import { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, BedDouble, ChevronLeft, ChevronRight, CreditCard, Compass, User } from 'lucide-react';
import { Alert, Badge, Box, Button, Container, Divider, Group, Stack, Text, Title } from '@mantine/core';
import type { Trip, TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup, ReisPaymentEnrichment } from '@salvemundi/validations/schema/trip.zod';
import { reisPaymentEnrichmentSchema } from '@salvemundi/validations/schema/trip.zod';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';
import BackButton from '@/components/ui/BackButton';
import ActivitySelector from './ActivitySelector';
import {
    updateSignupDetails,
    syncSignupActivities,
    initiateTripPaymentAction,
} from '@/server/actions/events/reis/reis-payment.actions';
import {
    calculateTripPricing,
    formatTripCurrency,
    type ActivitySelection,
} from '@/lib/reis';
import { NameConfirmModal } from './shared/NameConfirmModal';
import { toInternationalPhoneNumber } from '@/shared/lib/countries';
import { EnrichmentForm } from './payment/EnrichmentForm';
import { GroupSelector } from './payment/GroupSelector';
import { PaymentSummary } from './payment/PaymentSummary';
import { PaymentSuccess } from './payment/PaymentSuccess';

type FlowStep = 'details' | 'activities' | 'groups' | 'summary' | 'success';

interface TripPaymentFlowProps {
    signup: TripSignup;
    trip: Trip;
    allActivities: TripActivity[];
    initialActivitySelections: ActivitySelection[];
    paymentType: 'deposit' | 'final';
    token?: string;
    initialGroupsData?: ParticipantTripGroupsData | null;
    initialStep?: 'groups';
}

const ENRICHMENT_FIELD_ORDER: ReadonlyArray<keyof ReisPaymentEnrichment> = [
    'first_name',
    'last_name',
    'date_of_birth',
    'phone_number',
    'id_document',
    'document_number',
    'document_expiry_date',
    'allergies',
    'special_notes',
];

const toISOStringWithoutTimezone = (dateInput: string | Date | null | undefined): string => {
    if (!dateInput) return '';
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(date.getTime())) return '';

    const userTimezoneOffset = date.getTimezoneOffset() * 60000;
    const localDate = new Date(date.getTime() - userTimezoneOffset);
    return localDate.toISOString().split('T')[0];
};

const formatDateNL = (dateInput: string | Date) => {
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(date.getTime())) return 'Onbekend';
    return new Intl.DateTimeFormat('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
};

export default function ReisPaymentFlowIsland({
    signup,
    trip,
    allActivities,
    initialActivitySelections,
    paymentType,
    token,
    initialGroupsData = null,
    initialStep,
}: TripPaymentFlowProps) {
    const [groupsData, setGroupsData] = useState<ParticipantTripGroupsData | null>(initialGroupsData);
    const showGroupStep = Boolean(
        signup.deposit_paid === true &&
        trip.allow_group_selection === true &&
        groupsData?.hasSelectableGroups
    );
    const skipPaymentSummary = paymentType === 'final' && !trip.allow_final_payments;

    const interactiveSteps = useMemo<FlowStep[]>(() => {
        const list: FlowStep[] = ['details', 'activities'];
        if (showGroupStep) list.push('groups');
        if (!skipPaymentSummary) list.push('summary');
        return list;
    }, [showGroupStep, skipPaymentSummary]);

    const [step, setStep] = useState<FlowStep>(() =>
        initialStep === 'groups' && showGroupStep ? 'groups' : 'details'
    );
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showNameConfirm, setShowNameConfirm] = useState(false);
    const [localSignup, setLocalSignup] = useState(signup);

    useEffect(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [step]);

    const enrichmentSchema = useMemo(() => {
        return reisPaymentEnrichmentSchema.superRefine((data, ctx) => {
            if (!trip.is_bus_trip && data.document_expiry_date && trip.end_date) {
                const expiry = new Date(data.document_expiry_date);
                const tripEnd = new Date(trip.end_date);

                if (expiry < tripEnd) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        message: `Document moet geldig zijn tot tenminste het einde van de reis (${formatDateNL(tripEnd)}).`,
                        path: ['document_expiry_date'],
                    });
                }

                const maxExpiry = new Date(tripEnd);
                maxExpiry.setFullYear(maxExpiry.getFullYear() + 15);
                if (expiry > maxExpiry) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        message: 'Vervaldatum ligt te ver in de toekomst (max 15 jaar).',
                        path: ['document_expiry_date'],
                    });
                }
            }
        });
    }, [trip.end_date, trip.is_bus_trip]);

    const methods = useForm<ReisPaymentEnrichment>({
        resolver: zodResolver(enrichmentSchema),
        defaultValues: {
            first_name: localSignup.first_name || '',
            last_name: localSignup.last_name || '',
            phone_number: toInternationalPhoneNumber(localSignup.phone_number),
            date_of_birth: toISOStringWithoutTimezone(localSignup.date_of_birth),
            id_document: localSignup.id_document || 'none',
            document_number: localSignup.document_number || '',
            document_expiry_date: toISOStringWithoutTimezone(localSignup.document_expiry_date),
            extra_luggage: Boolean(localSignup.extra_luggage),
            allergies: localSignup.allergies || '',
            special_notes: localSignup.special_notes || '',
            willing_to_drive: Boolean(localSignup.willing_to_drive),
            is_bus_trip: Boolean(trip.is_bus_trip),
        },
        mode: 'onBlur',
        reValidateMode: 'onChange',
        shouldUnregister: false,
    });

    const { watch, getValues, trigger, setFocus } = methods;
    const firstName = watch('first_name');
    const [activitySelections, setActivitySelections] = useState<ActivitySelection[]>(
        () => initialActivitySelections
    );

    const pricing = useMemo(() => {
        return calculateTripPricing(
            trip,
            signup.role,
            activitySelections,
            allActivities,
            paymentType,
            Boolean(signup.deposit_paid)
        );
    }, [trip, signup.role, signup.deposit_paid, activitySelections, allActivities, paymentType]);

    const currentStepIndex = interactiveSteps.indexOf(step);
    const isInteractiveStep = step !== 'success' && currentStepIndex !== -1;

    const handlePrevious = () => {
        setError(null);
        if (currentStepIndex <= 0) {
            router.push('/reis');
            return;
        }
        setStep(interactiveSteps[currentStepIndex - 1]);
    };

    const handleNext = async () => {
        setError(null);
        setLoading(true);

        try {
            if (step === 'details') {
                const isValidForm = await trigger();
                if (!isValidForm) {
                    setLoading(false);
                    const errorKeys = new Set(Object.keys(methods.formState.errors));
                    const firstInvalidField = ENRICHMENT_FIELD_ORDER.find((field) => errorKeys.has(field));
                    if (firstInvalidField) {
                        setFocus(firstInvalidField);
                        const el = document.getElementById(firstInvalidField);
                        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                    return;
                }
                setShowNameConfirm(true);
                setLoading(false);
                return;
            }

            if (step === 'activities') {
                const res = await syncSignupActivities(signup.id || 0, activitySelections, token);
                if (!res.success) {
                    setError(res.error || 'Fout bij opslaan activiteiten.');
                    setLoading(false);
                    return;
                }
                setLoading(false);
                if (showGroupStep) {
                    setStep('groups');
                    return;
                }
                if (skipPaymentSummary) {
                    setStep('success');
                    return;
                }
                setStep('summary');
                return;
            }

            if (step === 'groups') {
                setLoading(false);
                if (skipPaymentSummary) {
                    setStep('success');
                    return;
                }
                setStep('summary');
                return;
            }

            if (step === 'summary') {
                const res = await initiateTripPaymentAction(signup.id || 0, paymentType, token);
                if (res.success && res.checkoutUrl) {
                    window.location.href = res.checkoutUrl;
                    return;
                }
                setError(res.success ? 'Betaalsessie starten mislukt.' : res.error || 'Betaalsessie starten mislukt.');
                setLoading(false);
                return;
            }

            setLoading(false);
        } catch {
            setError('Er is een onverwachte fout opgetreden.');
            setLoading(false);
        }
    };

    const confirmNameAndProceed = async () => {
        setShowNameConfirm(false);
        setLoading(true);
        try {
            const formData = getValues();
            const res = await updateSignupDetails(signup.id || 0, formData, token);
            if (!res.success) {
                setError(res.error || 'Fout bij opslaan gegevens.');
                setLoading(false);
                return;
            }
            setLocalSignup({ ...localSignup, ...formData });
            setLoading(false);
            setStep('activities');
        } catch {
            setError('Fout bij opslaan gegevens.');
            setLoading(false);
        }
    };

    const isLastNonPaymentStep = skipPaymentSummary && currentStepIndex === interactiveSteps.length - 1;
    const payButtonLabel =
        pricing.toPayNow > 0 ? `Betaal ${formatTripCurrency(pricing.toPayNow)}` : 'Betalen';

    return (
        <FormProvider {...methods}>
            <Container size="lg" py="xl">
                <Box component="form" autoComplete="off" onSubmit={(e) => e.preventDefault()}>
                    <Stack gap="xl">
                        <BackButton href="/reis" label="Terug naar reis" w="fit-content" />

                        <Box>
                            <Group justify="space-between" align="center" pb="md" wrap="wrap" gap="md">
                                <Stack gap={4}>
                                    <Group gap="sm">
                                        <Text span c="brand" lh={1}>
                                            {step === 'details' && <User size={26} />}
                                            {step === 'activities' && <Compass size={26} />}
                                            {step === 'groups' && <BedDouble size={26} />}
                                            {step === 'summary' && <CreditCard size={26} />}
                                        </Text>
                                        <Title order={1} size="h2" c="brand">
                                            {step === 'details' && 'Reisgegevens'}
                                            {step === 'activities' && 'Optionele activiteiten'}
                                            {step === 'groups' && (trip.is_bus_trip ? 'Kamer & bus' : 'Kamerindeling')}
                                            {step === 'summary' && 'Kostenoverzicht'}
                                            {step === 'success' && 'Keuzes opgeslagen'}
                                        </Title>
                                    </Group>
                                    <Text size="sm" c="dimmed">
                                        {step === 'details' && `Vul je gegevens aan voor ${trip.name}`}
                                        {step === 'activities' && 'Kies de extra activiteiten die je wilt doen'}
                                        {step === 'groups' &&
                                            (trip.is_bus_trip
                                                ? 'Kies optioneel je kamer en bus. Keuzes worden direct opgeslagen.'
                                                : 'Kies optioneel je kamer. Keuzes worden direct opgeslagen.')}
                                        {step === 'summary' && 'Controleer je overzicht'}
                                        {step === 'success' && 'Je keuzes zijn opgeslagen'}
                                    </Text>
                                </Stack>
                                {isInteractiveStep && (
                                    <Badge size="md" variant="light" color="brand">
                                        Stap {currentStepIndex + 1} van {interactiveSteps.length}
                                    </Badge>
                                )}
                            </Group>
                            <Divider />
                        </Box>

                        <Box py="xs">
                            <Box display={step === 'details' ? 'block' : 'none'}>
                                <EnrichmentForm trip={trip} hideHeader={true} />
                            </Box>
                            <Box display={step === 'activities' ? 'block' : 'none'}>
                                {paymentType === 'deposit' && (
                                    <Alert color="accent" variant="light" mb="lg" icon={<AlertCircle size={16} />}>
                                        De getoonde prijzen voor de activiteiten zijn op dit moment een schatting en kunnen nog wijzigen.
                                    </Alert>
                                )}
                                <ActivitySelector
                                    activities={allActivities}
                                    selectedSelections={activitySelections}
                                    onChange={setActivitySelections}
                                    hideHeader={true}
                                />
                            </Box>
                            {showGroupStep && groupsData && (
                                <Box display={step === 'groups' ? 'block' : 'none'}>
                                    <GroupSelector
                                        signupId={signup.id}
                                        token={token}
                                        initialData={groupsData}
                                        onDataChange={setGroupsData}
                                    />
                                </Box>
                            )}
                            <Box display={step === 'summary' ? 'block' : 'none'}>
                                <PaymentSummary pricing={pricing} paymentType={paymentType} hideHeader={true} />
                            </Box>
                            <Box display={step === 'success' ? 'block' : 'none'}>
                                <PaymentSuccess trip={trip} />
                            </Box>
                        </Box>

                        {isInteractiveStep && (
                            <>
                                <Divider />
                                <Group justify="space-between" align="flex-end" wrap="wrap" gap="md">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="md"
                                        onClick={handlePrevious}
                                        leftSection={<ChevronLeft size={16} />}
                                        w={{ base: '100%', sm: 'auto' }}
                                    >
                                        {currentStepIndex <= 0 ? 'Annuleren' : 'Vorige'}
                                    </Button>

                                    <Stack gap="sm" align="flex-end" w={{ base: '100%', sm: 'auto' }}>
                                        {error && (
                                            <Alert color="error" variant="light" icon={<AlertCircle size={16} />} w="100%">
                                                {error}
                                            </Alert>
                                        )}

                                        <Button
                                            type="button"
                                            size="md"
                                            onClick={() => void handleNext()}
                                            loading={loading}
                                            w={{ base: '100%', sm: 'auto' }}
                                            leftSection={step === 'summary' ? <CreditCard size={18} /> : undefined}
                                            rightSection={step !== 'summary' ? <ChevronRight size={16} /> : undefined}
                                        >
                                            {loading
                                                ? 'Verwerken...'
                                                : step === 'summary'
                                                    ? payButtonLabel
                                                    : isLastNonPaymentStep
                                                        ? 'Afronden'
                                                        : 'Volgende'}
                                        </Button>
                                    </Stack>
                                </Group>
                            </>
                        )}
                    </Stack>
                </Box>
            </Container>

            <NameConfirmModal
                isOpen={showNameConfirm}
                name={firstName}
                onConfirm={() => void confirmNameAndProceed()}
                onCancel={() => setShowNameConfirm(false)}
            />
        </FormProvider>
    );
}
