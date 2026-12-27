'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Mail, Send, Users } from 'lucide-react';
import {
    Alert,
    Badge,
    Button,
    Divider,
    Group,
    Modal,
    Paper,
    Radio,
    Stack,
    Text,
} from '@mantine/core';
import type { Trip, TripSignup } from '@salvemundi/validations';
import {
    summarizeTripGroupingMailAudience,
    type TripGroupMailAudience,
} from '@salvemundi/validations/client';
import { sendTripGroupingMailAction } from '@/server/actions/beheer/reis/beheer-reis-mail.actions';

interface ReisGroupingMailModalProps {
    opened: boolean;
    trip: Trip;
    signups: TripSignup[];
    onClose: () => void;
    onSent: (queuedCount: number) => void;
}

const AUDIENCE_OPTIONS: Array<{
    value: TripGroupMailAudience;
    label: string;
    description: string;
}> = [
    {
        value: 'guests_only',
        label: 'Alleen gasten',
        description: 'Gasten zonder Salve Mundi-account (aanbetaald & actief), handig om hun persoonlijke link toe te sturen.',
    },
    {
        value: 'assigned_only',
        label: 'Alle ingedeelde deelnemers',
        description: 'Alle actieve aanbetaalde deelnemers met minstens een toegewezen kamer of bus.',
    },
    {
        value: 'all_deposit_paid',
        label: 'Alle bevestigde / aanbetaalde deelnemers',
        description: 'Alle actieve deelnemers met betaalde aanbetaling (exclusief geannuleerd & wachtlijst).',
    },
];

export default function ReisGroupingMailModal({
    opened,
    trip,
    signups,
    onClose,
    onSent,
}: ReisGroupingMailModalProps) {
    const isBusTrip = Boolean(trip.is_bus_trip);
    const [audience, setAudience] = useState<TripGroupMailAudience>('all_deposit_paid');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const preview = useMemo(
        () => summarizeTripGroupingMailAudience(signups, audience, isBusTrip),
        [signups, audience, isBusTrip]
    );

    const handleClose = () => {
        if (sending) return;
        setError(null);
        onClose();
    };

    const handleSend = async () => {
        if (preview.totalRecipients === 0) return;

        setSending(true);
        setError(null);

        try {
            const res = await sendTripGroupingMailAction({
                tripId: trip.id,
                audience,
            });

            if (!res.success) {
                setError(res.error);
                return;
            }

            onSent(res.queuedCount);
            onClose();
        } catch {
            setError('Er ging iets mis bij het versturen van de indelingsmails.');
        } finally {
            setSending(false);
        }
    };

    const hasUnassignedWarning =
        preview.totalRecipients > 0 &&
        (preview.withoutRoomCount > 0 || (isBusTrip && preview.withoutBusCount > 0));

    return (
        <Modal
            opened={opened}
            onClose={handleClose}
            title="Persoonlijke indelingsmail versturen"
            size="lg"
        >
            <Stack gap="md">
                <Text size="sm" c="dimmed">
                    Elke ontvanger krijgt een persoonlijke e-mail met de eigen toegewezen kamer
                    {isBusTrip ? ' en bus' : ''}, eventuele notities
                    {trip.show_group_members !== false ? ', groepsgenoten' : ''} en de persoonlijke link
                    om de indeling te bekijken{trip.allow_group_selection ? ' of aan te passen' : ''}.
                </Text>

                <Radio.Group
                    label="Doelgroep"
                    value={audience}
                    onChange={(value: string) => {
                        if (
                            value === 'guests_only' ||
                            value === 'assigned_only' ||
                            value === 'all_deposit_paid'
                        ) {
                            setAudience(value);
                            setError(null);
                        }
                    }}
                >
                    <Stack gap="xs" mt="xs">
                        {AUDIENCE_OPTIONS.map((opt) => (
                            <Paper key={opt.value} p="sm" withBorder>
                                <Radio
                                    value={opt.value}
                                    label={opt.label}
                                    description={opt.description}
                                />
                            </Paper>
                        ))}
                    </Stack>
                </Radio.Group>

                <Divider />

                <Paper p="md" withBorder bg="var(--surface-subtle)">
                    <Stack gap="xs">
                        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                            <Group gap="xs">
                                <Users size={16} />
                                <Text fw={700} size="sm">
                                    Preview vóór verzenden
                                </Text>
                            </Group>
                            <Badge color={preview.totalRecipients > 0 ? 'brand' : 'error'} size="md">
                                {preview.totalRecipients} ontvanger{preview.totalRecipients === 1 ? '' : 's'}
                            </Badge>
                        </Group>

                        {preview.totalRecipients === 0 ? (
                            <Text size="sm" c="dimmed">
                                Er zijn geen actieve aanbetaalde deelnemers die aan dit filter voldoen.
                            </Text>
                        ) : (
                            <Group gap="xs" wrap="wrap">
                                <Badge color={preview.withoutRoomCount > 0 ? 'accent' : 'success'} variant="light">
                                    {preview.withoutRoomCount} zonder kamer
                                </Badge>
                                {isBusTrip && (
                                    <Badge color={preview.withoutBusCount > 0 ? 'accent' : 'success'} variant="light">
                                        {preview.withoutBusCount} zonder bus
                                    </Badge>
                                )}
                            </Group>
                        )}
                    </Stack>
                </Paper>

                {hasUnassignedWarning && (
                    <Alert color="accent" icon={<AlertTriangle size={16} />}>
                        Een deel van deze ontvangers is nog niet volledig ingedeeld. Zij ontvangen een nette fallbacktekst met hun persoonlijke link.
                    </Alert>
                )}

                {error && (
                    <Alert color="error" icon={<AlertTriangle size={16} />}>
                        {error}
                    </Alert>
                )}

                <Group justify="flex-end" gap="sm" mt="xs">
                    <Button type="button" variant="default" onClick={handleClose} disabled={sending}>
                        Annuleren
                    </Button>
                    <Button
                        type="button"
                        leftSection={sending ? <Mail size={16} /> : <Send size={16} />}
                        loading={sending}
                        disabled={preview.totalRecipients === 0}
                        onClick={() => {
                            void handleSend();
                        }}
                    >
                        Verstuur naar {preview.totalRecipients} ontvanger{preview.totalRecipients === 1 ? '' : 's'}
                    </Button>
                </Group>
            </Stack>
        </Modal>
    );
}
