'use client';

import { FileText, CreditCard, Bus, AlertCircle } from 'lucide-react';
import {
    Box,
    Card,
    Divider,
    Group,
    NativeSelect,
    Paper,
    SimpleGrid,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import type { TripSignup } from '@salvemundi/validations';
import { parseBoolean } from '@salvemundi/validations/client';
import { toISODate, formatShortDate } from '@/lib/utils/date-utils';
import { useGuardAccess } from '@/components/ui/beheer/BeheerGuardClient';
import { TRIP_SIGNUP_STATUS_OPTIONS } from '@/lib/reis/trip-beheer.utils';
import {
    Input,
    Textarea,
    FormBooleanSwitch,
    DateAndLabel,
    PhoneAndLabel,
} from './ReisSignupFormFields';

interface ReisSignupFormProps {
    signup: TripSignup;
    initialData?: Partial<TripSignup>;
    isBusTrip?: boolean;
    selectedStatus: string;
    onStatusChange: (status: string) => void;
}

export default function ReisSignupForm({
    signup,
    initialData,
    isBusTrip = false,
    selectedStatus,
    onStatusChange,
}: ReisSignupFormProps) {
    const { canExport } = useGuardAccess();

    return (
        <Stack gap="lg">
            <Card withBorder padding="lg">
                <Group gap="sm" mb="md">
                    <ThemeIcon size="md">
                        <FileText size={16} />
                    </ThemeIcon>
                    <Box>
                        <Title order={2} size="h5">
                            Persoonsgegevens
                        </Title>
                        <Text size="xs" c="dimmed">
                            Contact, documenten en bijzonderheden
                        </Text>
                    </Box>
                </Group>
                <Divider mb="lg" />

                <Stack gap="md">
                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                        <Input
                            label="Voornaam"
                            name="first_name"
                            defaultValue={initialData?.first_name || signup.first_name}
                            required
                            placeholder="Bijv. Jan"
                        />
                        <Input
                            label="Achternaam"
                            name="last_name"
                            defaultValue={initialData?.last_name || signup.last_name}
                            required
                            placeholder="Bijv. de Vries"
                        />
                        <Box style={{ gridColumn: '1 / -1' }}>
                            <Input
                                label="E-mailadres"
                                name="email"
                                type="email"
                                defaultValue={initialData?.email || signup.email}
                                required
                                placeholder="jan@voorbeeld.nl"
                            />
                        </Box>
                        <PhoneAndLabel
                            label="Telefoonnummer"
                            name="phone_number"
                            defaultValue={initialData?.phone_number || signup.phone_number || ''}
                        />
                        <DateAndLabel
                            label="Geboortedatum"
                            name="date_of_birth"
                            defaultValue={
                                initialData?.date_of_birth ||
                                (signup.date_of_birth ? toISODate(signup.date_of_birth) : '')
                            }
                        />
                    </SimpleGrid>

                    {!isBusTrip ? (
                        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                            <NativeSelect
                                label="Type ID-bewijs"
                                name="id_document"
                                defaultValue={initialData?.id_document || signup.id_document || ''}
                                data={[
                                    { value: '', label: 'Niet opgegeven' },
                                    { value: 'passport', label: 'Paspoort' },
                                    { value: 'id_card', label: 'Identiteitskaart (ID)' },
                                ]}
                            />
                            {canExport && (
                                <Input
                                    label="Documentnummer"
                                    name="document_number"
                                    defaultValue={
                                        initialData?.document_number ||
                                        signup.document_number ||
                                        ''
                                    }
                                    placeholder="ID- of paspoortnummer"
                                />
                            )}
                            <DateAndLabel
                                label="Vervaldatum document"
                                name="document_expiry_date"
                                defaultValue={
                                    initialData?.document_expiry_date ||
                                    (signup.document_expiry_date
                                        ? toISODate(signup.document_expiry_date)
                                        : '')
                                }
                            />
                            <Group align="flex-end" pb={6}>
                                <FormBooleanSwitch
                                    label="Extra koffer"
                                    name="extra_luggage"
                                    defaultChecked={
                                        initialData
                                            ? parseBoolean(initialData.extra_luggage)
                                            : parseBoolean(signup.extra_luggage)
                                    }
                                />
                            </Group>
                        </SimpleGrid>
                    ) : (
                        <Paper withBorder p="sm">
                            <Group justify="space-between" wrap="wrap" gap="xs">
                                <Group gap="xs">
                                    <Bus size={16} />
                                    <Text size="xs" fw={600} c="dimmed">
                                        Busvervoer
                                    </Text>
                                </Group>
                                <FormBooleanSwitch
                                    label="Beschikbaar als chauffeur"
                                    name="willing_to_drive"
                                    defaultChecked={
                                        initialData
                                            ? parseBoolean(initialData.willing_to_drive)
                                            : parseBoolean(signup.willing_to_drive)
                                    }
                                />
                            </Group>
                        </Paper>
                    )}

                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                        <Textarea
                            label="Allergieën / Dieet"
                            name="allergies"
                            defaultValue={initialData?.allergies || signup.allergies || ''}
                            placeholder="Geen allergieën opgegeven"
                        />
                        <Textarea
                            label="Bijzonderheden"
                            name="special_notes"
                            defaultValue={initialData?.special_notes || signup.special_notes || ''}
                            placeholder="Overige opmerkingen"
                        />
                    </SimpleGrid>
                </Stack>
            </Card>

            <Card withBorder padding="lg">
                <Group gap="sm" mb="md">
                    <ThemeIcon size="md">
                        <CreditCard size={16} />
                    </ThemeIcon>
                    <Box>
                        <Title order={2} size="h5">
                            Status &amp; Betaling
                        </Title>
                        <Text size="xs" c="dimmed">
                            Aanmeldstatus, rol en betaalstatus
                        </Text>
                    </Box>
                </Group>
                <Divider mb="lg" />

                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                    <Stack gap="md">
                        <NativeSelect
                            label="Registratiestatus"
                            name="status"
                            value={selectedStatus}
                            onChange={(e) => onStatusChange(e.currentTarget.value)}
                            data={TRIP_SIGNUP_STATUS_OPTIONS.map((opt) => ({
                                value: opt.value,
                                label: opt.label,
                            }))}
                        />
                        <NativeSelect
                            label="Deelnemerrol"
                            name="role"
                            defaultValue={initialData?.role || signup.role}
                            data={[
                                { value: 'participant', label: 'Reguliere reiziger' },
                                { value: 'crew', label: 'Crew / Organisatie' },
                            ]}
                        />
                    </Stack>

                    <Stack gap="md">
                        <Paper withBorder p="md">
                            <Stack gap="md">
                                <Group justify="space-between" gap="md">
                                    <FormBooleanSwitch
                                        label="Aanbetaling voldaan"
                                        name="deposit_paid"
                                        defaultChecked={
                                            initialData
                                                ? parseBoolean(initialData.deposit_paid)
                                                : parseBoolean(signup.deposit_paid)
                                        }
                                    />
                                    {signup.deposit_paid_at && (
                                        <Text size="xs" c="dimmed">
                                            {formatShortDate(new Date(signup.deposit_paid_at))}
                                        </Text>
                                    )}
                                </Group>
                                <Group justify="space-between" gap="md">
                                    <FormBooleanSwitch
                                        label="Restbetaling voldaan"
                                        name="full_payment_paid"
                                        defaultChecked={
                                            initialData
                                                ? parseBoolean(initialData.full_payment_paid)
                                                : parseBoolean(signup.full_payment_paid)
                                        }
                                    />
                                    {signup.full_payment_paid_at && (
                                        <Text size="xs" c="dimmed">
                                            {formatShortDate(new Date(signup.full_payment_paid_at))}
                                        </Text>
                                    )}
                                </Group>
                            </Stack>
                        </Paper>

                        <Group gap="xs" wrap="nowrap">
                            <Text span c="brand" lh={1}>
                                <AlertCircle size={14} />
                            </Text>
                            <Text size="xs" c="dimmed">
                                Handmatige wijzigingen van de betaalstatus sturen geen automatische e-mail.
                            </Text>
                        </Group>
                    </Stack>
                </SimpleGrid>
            </Card>
        </Stack>
    );
}
