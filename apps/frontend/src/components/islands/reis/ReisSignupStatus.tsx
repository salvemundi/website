import Link from '@/components/ui/Link';
import {
    BedDouble,
    CheckCircle2,
    Clock,
    Compass,
    CreditCard,
    Hourglass,
    XCircle,
} from 'lucide-react';
import { Alert, Badge, Button, Divider, Group, Paper, Stack, Text, Title } from '@mantine/core';
import type { Trip, TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';
import { buildReisPaymentHref } from '@/lib/reis';
import { AssignedGroupsSummary } from './shared/AssignedGroupsSummary';

interface ReisSignupStatusProps {
    userSignup: TripSignup;
    nextTrip: Trip | null;
    error: string | null;
    groupsData?: ParticipantTripGroupsData | null;
    selectedActivities?: TripActivity[];
    accessToken?: string;
}

interface StatusPresentation {
    label: string;
    description: string;
    color: 'brand' | 'accent' | 'success' | 'error';
    icon: React.ReactNode;
}

function getSignupStatusPresentation(
    signup: TripSignup,
    nextTrip: Trip | null
): StatusPresentation {
    if (signup.status === 'waitlist') {
        return {
            label: 'Op de wachtlijst',
            description:
                'Zodra er een plek vrijkomt en je status wordt aangepast naar Bevestigd, ontvang je bericht van de Reiscommissie.',
            color: 'accent',
            icon: <Hourglass size={16} />,
        };
    }

    if (signup.status === 'cancelled') {
        return {
            label: 'Geannuleerd',
            description: 'Je aanmelding voor deze reis is geannuleerd.',
            color: 'error',
            icon: <XCircle size={16} />,
        };
    }

    if (signup.status === 'registered') {
        return {
            label: 'Aanmelding ontvangen',
            description:
                'Je aanmelding wordt beoordeeld door de Reiscommissie. Zodra je plek is bevestigd ontvang je een e-mail.',
            color: 'brand',
            icon: <Clock size={16} />,
        };
    }

    if (signup.full_payment_paid) {
        return {
            label: 'Volledig betaald',
            description: 'Je deelname is helemaal rond. Alle gegevens en betalingen zijn verwerkt.',
            color: 'success',
            icon: <CheckCircle2 size={16} />,
        };
    }

    if (!signup.deposit_paid) {
        return nextTrip?.allow_deposit_payments
            ? {
                  label: 'Aanbetaling open',
                  description: 'Je plek is bevestigd. Rond je aanbetaling af om je deelname definitief te maken.',
                  color: 'accent',
                  icon: <CreditCard size={16} />,
              }
            : {
                  label: 'Bevestigd (aanbetaling volgt)',
                  description:
                      'De aanbetalingen zijn nog niet geopend. Je ontvangt een e-mail zodra je kunt betalen.',
                  color: 'brand',
                  icon: <Clock size={16} />,
              };
    }

    if (!nextTrip?.allow_final_payments) {
        return {
            label: 'Aanbetaling voldaan',
            description:
                'De restbetaling is nog niet geopend. Je kunt alvast je optionele activiteiten doorgeven of aanpassen.',
            color: 'success',
            icon: <CheckCircle2 size={16} />,
        };
    }

    return {
        label: 'Restbetaling open',
        description: 'Rond je activiteitenkeuze en restbetaling af om je reis definitief te maken.',
        color: 'accent',
        icon: <CreditCard size={16} />,
    };
}

export function ReisSignupStatus({
    userSignup,
    nextTrip,
    error,
    groupsData = null,
    selectedActivities = [],
    accessToken,
}: ReisSignupStatusProps) {
    const presentation = getSignupStatusPresentation(userSignup, nextTrip);

    const isEligibleForGroups =
        userSignup.deposit_paid === true &&
        userSignup.status !== 'cancelled' &&
        userSignup.status !== 'waitlist';

    const canEditGroups = Boolean(
        isEligibleForGroups &&
            nextTrip?.allow_group_selection === true &&
            groupsData?.hasSelectableGroups
    );

    const hasChosenGroup = Boolean(
        groupsData?.currentRoom || (groupsData?.isBusTrip && groupsData.currentBus)
    );

    const groupSelectionHref = buildReisPaymentHref('final', {
        signupId: userSignup.id,
        accessToken,
        step: 'groups',
    });
    const depositHref = buildReisPaymentHref('deposit', {
        signupId: userSignup.id,
        accessToken,
    });
    const finalHref = buildReisPaymentHref('final', {
        signupId: userSignup.id,
        accessToken,
    });

    const showDepositAction =
        userSignup.status === 'confirmed' &&
        !userSignup.full_payment_paid &&
        !userSignup.deposit_paid &&
        Boolean(nextTrip?.allow_deposit_payments);

    const showFinalPaymentAction =
        userSignup.status === 'confirmed' &&
        !userSignup.full_payment_paid &&
        Boolean(nextTrip?.allow_final_payments);

    const showActivitiesAction =
        userSignup.status === 'confirmed' &&
        !userSignup.full_payment_paid &&
        userSignup.deposit_paid === true &&
        !nextTrip?.allow_final_payments;

    return (
        <Stack gap="md">
            {error && <Alert color="error">{error}</Alert>}

            <Paper
                p="md"
                withBorder
                style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--surface-subtle-border)',
                }}
            >
                <Stack gap="xs">
                    <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                        <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                            Jouw inschrijving
                        </Text>
                        <Badge color={presentation.color} variant="light" leftSection={presentation.icon}>
                            {presentation.label}
                        </Badge>
                    </Group>
                    <Text size="sm" c="dimmed">
                        {presentation.description}
                    </Text>
                </Stack>
            </Paper>

            {selectedActivities.length > 0 && (
                <Stack gap="xs">
                    <Title order={3} size="h5" c="brand">
                        Gekozen activiteiten
                    </Title>
                    <Group gap="xs" wrap="wrap">
                        {selectedActivities.map((activity) => (
                            <Badge key={activity.id} variant="light" color="brand" leftSection={<Compass size={12} />}>
                                {activity.name}
                            </Badge>
                        ))}
                    </Group>
                </Stack>
            )}

            {isEligibleForGroups && groupsData && (
                <>
                    <Divider />
                    <Stack gap="sm">
                        <Title order={3} size="h5" c="brand">
                            {groupsData.isBusTrip ? 'Kamer- & busindeling' : 'Kamerindeling'}
                        </Title>
                        <AssignedGroupsSummary groupsData={groupsData} />
                        {canEditGroups && (
                            <Group>
                                <Button
                                    component={Link}
                                    href={groupSelectionHref}
                                    variant="light"
                                    leftSection={<BedDouble size={18} />}
                                >
                                    {hasChosenGroup
                                        ? 'Indeling wijzigen'
                                        : groupsData.isBusTrip
                                            ? 'Kamer & bus kiezen'
                                            : 'Kamer kiezen'}
                                </Button>
                            </Group>
                        )}
                    </Stack>
                </>
            )}

            {(showDepositAction || showFinalPaymentAction || showActivitiesAction) && (
                <>
                    <Divider />
                    <Stack gap="xs">
                        {showDepositAction && (
                            <Button
                                component={Link}
                                href={depositHref}
                                size="md"
                                fullWidth
                                leftSection={<CreditCard size={18} />}
                            >
                                Ga naar aanbetaling
                            </Button>
                        )}

                        {!showDepositAction && showFinalPaymentAction && (
                            <Button
                                component={Link}
                                href={finalHref}
                                size="md"
                                fullWidth
                                leftSection={<CreditCard size={18} />}
                            >
                                {userSignup.deposit_paid
                                    ? 'Ga naar restbetaling'
                                    : 'Ga naar volledige betaling'}
                            </Button>
                        )}

                        {showActivitiesAction && (
                            <Button
                                component={Link}
                                href={finalHref}
                                size="md"
                                fullWidth
                                leftSection={<Compass size={18} />}
                            >
                                Activiteiten beheren
                            </Button>
                        )}
                    </Stack>
                </>
            )}
        </Stack>
    );
}
