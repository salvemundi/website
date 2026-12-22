'use client';

import { useEffect, useRef, useState } from 'react';
import { useForm, Controller, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
    Alert,
    Anchor,
    Box,
    Button,
    Checkbox,
    Group,
    InputWrapper,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { notifications } from '@mantine/notifications';
import { AlertCircle, ArrowRight, Info, LogIn, Users } from 'lucide-react';
import { createTripSignup } from '@/server/actions/events/reis/reis-mutations.actions';
import type { Trip } from '@salvemundi/validations/schema/beheer-trip.zod';
import { reisSignupFormSchema, type ReisSignupForm } from '@salvemundi/validations/schema/trip.zod';
import { PhoneInput } from '@/shared/ui/PhoneInput';
import { ObfuscatedEmail } from '@/components/ui/security/ObfuscatedEmail';
import { formatPhoneNumber } from '@/lib/utils/phone-utils';
import { toLocalISOString } from '@/lib/utils/date-utils';
import { getLoginCallbackURL } from '@/lib/utils/login-redirect';
import { authClient } from '@/lib/auth';
import { isSalveMundiEmail } from '@/lib/reis';
import { NameConfirmModal } from './shared/NameConfirmModal';
import { RegistrationSuccess } from './registration/RegistrationSuccess';

export interface ReisPrefillUser {
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone_number?: string | null;
    date_of_birth?: string | null;
}

interface ReisRegistrationFormProps {
    nextTrip: Trip;
    participantsCount: number;
    isFull: boolean;
    currentUser: ReisPrefillUser | null;
    onRefresh?: () => void;
    termsFileUrl?: string | null;
}

const parseNlDate = (input: string): string | null => {
    const trimmed = input.trim();
    const nlMatch = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(trimmed);
    if (nlMatch) {
        return `${nlMatch[3]}-${nlMatch[2].padStart(2, '0')}-${nlMatch[1].padStart(2, '0')}`;
    }
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    return isoMatch ? trimmed : null;
};

const FIELD_ORDER: ReadonlyArray<keyof ReisSignupForm> = [
    'first_name',
    'last_name',
    'email',
    'date_of_birth',
    'phone_number',
    'terms_accepted',
];

export function ReisRegistrationForm({
    nextTrip,
    participantsCount,
    isFull,
    currentUser,
    onRefresh,
    termsFileUrl,
}: ReisRegistrationFormProps) {
    const [isSuccess, setIsSuccess] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loginLoading, setLoginLoading] = useState(false);
    const [showNameConfirm, setShowNameConfirm] = useState(false);
    const [pendingData, setPendingData] = useState<ReisSignupForm | null>(null);
    const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (refreshTimerRef.current) {
                clearTimeout(refreshTimerRef.current);
            }
        };
    }, []);

    const formatDateForInput = (dateStr?: string | null) => {
        if (!dateStr) return '';
        return toLocalISOString(dateStr) || '';
    };

    const {
        register,
        control,
        handleSubmit,
        watch,
        setFocus,
        formState: { errors },
    } = useForm<ReisSignupForm>({
        resolver: zodResolver(reisSignupFormSchema),
        mode: 'onBlur',
        reValidateMode: 'onChange',
        defaultValues: {
            trip_id: nextTrip.id,
            first_name: '',
            last_name: currentUser?.last_name || '',
            email: currentUser?.email || '',
            phone_number: formatPhoneNumber(currentUser?.phone_number),
            date_of_birth: formatDateForInput(currentUser?.date_of_birth),
            terms_accepted: false,
        },
    });

    const firstName = watch('first_name');
    const watchedEmail = watch('email');
    const showSalveMundiEmailWarning = !currentUser && isSalveMundiEmail(watchedEmail);

    const handleMicrosoftLogin = async () => {
        setLoginLoading(true);
        try {
            await authClient.signIn.social({
                provider: 'microsoft',
                callbackURL: getLoginCallbackURL('/reis'),
            });
        } catch {
            setLoginLoading(false);
            notifications.show({
                title: 'Inloggen mislukt',
                message: 'Probeer het opnieuw of schrijf je alvast in als gast.',
                color: 'error',
            });
        }
    };

    const onSubmit = (data: ReisSignupForm) => {
        setPendingData(data);
        setShowNameConfirm(true);
    };

    const onInvalid = (fieldErrors: FieldErrors<ReisSignupForm>) => {
        const errorKeys = new Set(Object.keys(fieldErrors));
        const firstInvalidField = FIELD_ORDER.find((field) => errorKeys.has(field));
        if (firstInvalidField) {
            setFocus(firstInvalidField);
            const element = document.getElementById(`field-${firstInvalidField}`);
            element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const confirmAndSubmit = async () => {
        if (!pendingData) return;

        setShowNameConfirm(false);
        setLoading(true);
        try {
            const result = await createTripSignup(pendingData, nextTrip.id);
            if (!result.success) {
                notifications.show({
                    title: 'Aanmelden mislukt',
                    message: result.message || 'Fout bij inschrijven.',
                    color: 'error',
                });
            } else {
                setIsSuccess(true);
                notifications.show({
                    title: isFull ? 'Op de wachtlijst geplaatst' : 'Aanmelding ontvangen',
                    message: isFull
                        ? 'Je staat op de wachtlijst voor deze reis.'
                        : 'Je aanmelding is succesvol ontvangen.',
                    color: 'success',
                });

                if (currentUser && onRefresh) {
                    refreshTimerRef.current = setTimeout(() => {
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                        onRefresh();
                    }, 1000);
                }
            }
        } catch {
            notifications.show({
                title: 'Onverwachte fout',
                message: 'Er is een onverwachte fout opgetreden bij het verzenden.',
                color: 'error',
            });
        } finally {
            setLoading(false);
        }
    };

    if (isSuccess) {
        return (
            <RegistrationSuccess
                isLoggedIn={Boolean(currentUser)}
                email={pendingData?.email}
                isWaitlist={isFull}
            />
        );
    }

    return (
        <>
            <NameConfirmModal
                isOpen={showNameConfirm}
                name={firstName}
                onConfirm={() => {
                    void confirmAndSubmit();
                }}
                onCancel={() => setShowNameConfirm(false)}
            />

            <Box
                component="form"
                onSubmit={(e) => {
                    void handleSubmit(onSubmit, onInvalid)(e);
                }}
                autoComplete="off"
                suppressHydrationWarning
            >
                <Stack gap="md">
                    {isFull && (
                        <Alert color="accent" variant="light" icon={<Users size={16} />} title="Reis is vol (wachtlijst)">
                            <Text size="xs">
                                Alle {nextTrip.max_participants} plekken zijn momenteel bezet ({participantsCount} aanmeldingen).
                                Je kunt je wel aanmelden voor de wachtlijst. Zodra er een plek vrijkomt en je status op Bevestigd wordt gezet, ontvang je bericht.
                            </Text>
                        </Alert>
                    )}

                    {currentUser ? (
                        <Alert color="brand" variant="light" icon={<Info size={16} />}>
                            <Text size="xs">
                                Je bent ingelogd met je Salve Mundi-account. Je gegevens zijn alvast ingevuld en je status blijft altijd terug te vinden op deze pagina.
                            </Text>
                        </Alert>
                    ) : (
                        <Alert color="brand" variant="light" icon={<Info size={16} />}>
                            <Stack gap="xs">
                                <Text size="xs">
                                    Heb je een Salve Mundi-account? Log eerst in zodat je jouw status, activiteiten en kamerindeling altijd via je account kunt bekijken in plaats van via losse mail-links. Inschrijven als gast blijft gewoon mogelijk.
                                </Text>
                                <Group>
                                    <Button
                                        type="button"
                                        variant="light"
                                        size="xs"
                                        loading={loginLoading}
                                        leftSection={<LogIn size={14} />}
                                        onClick={() => {
                                            void handleMicrosoftLogin();
                                        }}
                                    >
                                        Inloggen met Salve Mundi-account
                                    </Button>
                                </Group>
                            </Stack>
                        </Alert>
                    )}

                    <Text size="sm" c="dimmed">
                        Dit is een vrijblijvende aanmelding. De betaling volgt pas zodra je plek is bevestigd.
                    </Text>

                    <TextInput
                        id="field-first_name"
                        label="Voornaam (zoals op paspoort of ID)"
                        description="Gebruik je volledige voornaam precies zoals op je identiteitsbewijs voor je ticket."
                        required
                        placeholder="Volledige voornaam"
                        autoComplete="one-time-code"
                        error={errors.first_name?.message}
                        {...register('first_name')}
                    />

                    <TextInput
                        id="field-last_name"
                        label="Tussenvoegsel & achternaam"
                        required
                        placeholder="Achternaam (incl. tussenvoegsel)"
                        autoComplete="off"
                        error={errors.last_name?.message}
                        {...register('last_name')}
                    />

                    <Stack gap="xs">
                        <TextInput
                            id="field-email"
                            type="email"
                            label="E-mailadres"
                            required
                            placeholder="jouw@email.nl"
                            autoComplete="off"
                            data-lpignore="true"
                            error={errors.email?.message}
                            {...register('email')}
                        />

                        {showSalveMundiEmailWarning && (
                            <Alert
                                color="accent"
                                variant="light"
                                icon={<AlertCircle size={16} />}
                                title="Salve Mundi-e-mailadres herkend"
                            >
                                <Stack gap="xs">
                                    <Text size="xs">
                                        Je vult een Salve Mundi-e-mailadres in zonder ingelogd te zijn. Log in met je account voor de beste ervaring. Gaat de inschrijving hard of lukt inloggen niet? Dan kun je gewoon doorgaan als gast.
                                    </Text>
                                    <Group gap="xs">
                                        <Button
                                            type="button"
                                            variant="light"
                                            size="xs"
                                            loading={loginLoading}
                                            leftSection={<LogIn size={14} />}
                                            onClick={() => {
                                                void handleMicrosoftLogin();
                                            }}
                                        >
                                            Inloggen
                                        </Button>
                                    </Group>
                                    <Text size="xs" c="dimmed">
                                        Lukt inloggen niet? Mail{' '}
                                        <Text span c="brand" fw={600}>
                                            <ObfuscatedEmail email="ict@salvemundi.nl" showIcon={false} size="xs" />
                                        </Text>{' '}
                                        of{' '}
                                        <Text span c="brand" fw={600}>
                                            <ObfuscatedEmail email="bestuur@salvemundi.nl" showIcon={false} size="xs" />
                                        </Text>
                                        .
                                    </Text>
                                </Stack>
                            </Alert>
                        )}
                    </Stack>

                    <Controller
                        name="date_of_birth"
                        control={control}
                        render={({ field }) => (
                            <DateInput
                                id="field-date_of_birth"
                                label="Geboortedatum"
                                required
                                value={field.value || null}
                                onChange={(val) => field.onChange(val ?? '')}
                                onBlur={field.onBlur}
                                valueFormat="DD-MM-YYYY"
                                dateParser={parseNlDate}
                                placeholder="dd-mm-jjjj"
                                autoComplete="off"
                                error={errors.date_of_birth?.message}
                            />
                        )}
                    />

                    <InputWrapper
                        label="Telefoonnummer"
                        labelProps={{ htmlFor: 'field-phone_number' }}
                        required
                        error={errors.phone_number?.message}
                    >
                        <Controller
                            name="phone_number"
                            control={control}
                            render={({ field }) => (
                                <PhoneInput
                                    {...field}
                                    id="field-phone_number"
                                    placeholder="06 12345678"
                                    autoComplete="off"
                                    error={Boolean(errors.phone_number)}
                                />
                            )}
                        />
                    </InputWrapper>

                    <Controller
                        name="terms_accepted"
                        control={control}
                        render={({ field }) => (
                            <Checkbox
                                id="field-terms_accepted"
                                checked={field.value}
                                onChange={(e) => field.onChange(e.currentTarget.checked)}
                                onBlur={field.onBlur}
                                error={errors.terms_accepted?.message}
                                label={
                                    <>
                                        Ik accepteer de{' '}
                                        <Anchor
                                            href={termsFileUrl || '/reisvoorwaarden.pdf'}
                                            download
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            c="brand"
                                            fw={600}
                                            td="underline"
                                        >
                                            algemene voorwaarden
                                        </Anchor>
                                    </>
                                }
                            />
                        )}
                    />

                    <TextInput
                        {...register('website')}
                        display="none"
                        tabIndex={-1}
                        autoComplete="off"
                        suppressHydrationWarning
                    />

                    <Button
                        type="submit"
                        size="md"
                        fullWidth
                        loading={loading}
                        mt="xs"
                        rightSection={!loading ? <ArrowRight size={18} /> : undefined}
                    >
                        {loading
                            ? 'Bezig met aanmelden...'
                            : isFull
                                ? 'Aanmelden voor wachtlijst'
                                : 'Aanmelden voor de reis'}
                    </Button>
                </Stack>
            </Box>
        </>
    );
}
