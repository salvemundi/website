'use client';

import { Mail, Phone, Calendar, Pen, Save, LogOut, X } from 'lucide-react';
import { ActionIcon, Box, Button, Group, Paper, SimpleGrid, Stack, Text } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { Tile, formatForBreak } from './ProfielUI';
import { formatDate } from '@/shared/lib/utils/date';
import { parseNlDate } from '@/lib/utils/date-utils';
import { formatPhoneNumber } from '@/lib/utils/phone-utils';
import { authClient } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { UseFormRegister, UseFormHandleSubmit } from 'react-hook-form';
import { safeConsoleError } from '@/server/utils/logger';
import { PhoneInput } from '@/shared/ui/PhoneInput';
import BorrelBarClaimCard from './BorrelBarClaimCard';
import { type BorrelBarClaimStatus } from '@/server/actions/profile/borrelbar-claim.actions';

interface ProfielDetailsProps {
    user?: {
        email?: string | null;
        fontys_email?: string | null;
        phone_number?: string | null;
        date_of_birth?: string | null;
    };
    borrelBarClaimStatus?: BorrelBarClaimStatus;
    isEditingPhoneNumber?: boolean;
    setIsEditingPhoneNumber?: (val: boolean) => void;
    registerPhone: UseFormRegister<{ phone_number?: string | null }>;
    handleSubmitPhone: UseFormHandleSubmit<{ phone_number?: string | null }>;
    onSavePhone?: (data: { phone_number?: string | null }) => void;
    isEditingDateOfBirth?: boolean;
    setIsEditingDateOfBirth?: (val: boolean) => void;
    dateOfBirthInput?: string | null;
    setDateOfBirthInput?: (val: string | null) => void;
    onSaveDateOfBirth?: () => void;
    isPending?: boolean;
}

export default function ProfielDetails({
    user = {},
    borrelBarClaimStatus,
    isEditingPhoneNumber = false,
    setIsEditingPhoneNumber = () => { },
    registerPhone,
    handleSubmitPhone,
    onSavePhone = () => { },
    isEditingDateOfBirth = false,
    setIsEditingDateOfBirth = () => { },
    dateOfBirthInput = null,
    setDateOfBirthInput = () => { },
    onSaveDateOfBirth = () => { },
    isPending = false
}: ProfielDetailsProps) {
    const router = useRouter();

    const handleLogout = async () => {
        try {
            await authClient.signOut();
            router.push('/?noAuto=true');
            router.refresh();
        } catch (error) {
            safeConsoleError('[ProfielDetails.tsx][ProfielDetails] ', error);
        }
    };

    const logoutButton = (
        <Button
            type="button"
            color="error"
            size="xs"
            leftSection={<LogOut size={14} />}
            onClick={() => {
                void handleLogout();
            }}
        >
            Uitloggen
        </Button>
    );

    return (
        <Tile
            title="Mijn gegevens"
            icon={<Mail size={20} />}
            actions={logoutButton}
        >
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <Stack gap={6}>
                    <Text size="xs" fw={900} tt="uppercase" c="brand" pl={4}>
                        E-mailadres
                    </Text>
                    <Paper p="md" withBorder mih={68}>
                        <Group gap="md" wrap="nowrap" h="100%">
                            <Text span c="brand" lh={1}>
                                <Mail size={20} />
                            </Text>
                            <Text size="sm" fw={700} style={{ wordBreak: 'break-word', minWidth: 0 }}>
                                {formatForBreak(user.email) || 'Geen email'}
                            </Text>
                        </Group>
                    </Paper>
                </Stack>

                {user.fontys_email && (
                    <Stack gap={6}>
                        <Text size="xs" fw={900} tt="uppercase" c="brand" pl={4}>
                            Fontys e-mail
                        </Text>
                        <Paper p="md" withBorder mih={68}>
                            <Group gap="md" wrap="nowrap" h="100%">
                                <Text span c="brand" lh={1}>
                                    <Mail size={20} />
                                </Text>
                                <Text size="sm" fw={700} style={{ wordBreak: 'break-word', minWidth: 0 }}>
                                    {formatForBreak(user.fontys_email)}
                                </Text>
                            </Group>
                        </Paper>
                    </Stack>
                )}

                <Stack gap={6}>
                    <Group justify="space-between" align="center" pl={4} h={20}>
                        <Text size="xs" fw={900} tt="uppercase" c="brand">
                            Telefoonnummer
                        </Text>
                        {!isEditingPhoneNumber && (
                            <ActionIcon
                                type="button"
                                size="sm"
                                onClick={() => setIsEditingPhoneNumber(true)}
                                aria-label="Telefoonnummer bewerken"
                            >
                                <Pen size={14} />
                            </ActionIcon>
                        )}
                    </Group>
                    <Paper p="md" withBorder mih={68}>
                        <Group gap="md" wrap="nowrap" h="100%">
                            <Text span c="brand" lh={1}>
                                <Phone size={20} />
                            </Text>
                            {isEditingPhoneNumber ? (
                                <Box
                                    component="form"
                                    onSubmit={(e) => {
                                        void handleSubmitPhone(onSavePhone)(e);
                                    }}
                                    style={{ flex: 1, minWidth: 0 }}
                                    autoComplete="off"
                                >
                                    <Group gap="xs" wrap="nowrap" align="flex-start">
                                        <Box flex={1} miw={0}>
                                            <PhoneInput {...registerPhone('phone_number')} />
                                        </Box>
                                        <ActionIcon
                                            type="submit"
                                            size="lg"
                                            loading={isPending}
                                            aria-label="Telefoonnummer opslaan"
                                        >
                                            <Save size={16} />
                                        </ActionIcon>
                                    </Group>
                                </Box>
                            ) : (
                                <Text size="sm" fw={700}>
                                    {formatPhoneNumber(user.phone_number) || 'Niet ingesteld'}
                                </Text>
                            )}
                        </Group>
                    </Paper>
                </Stack>

                <Stack gap={6}>
                    <Group justify="space-between" align="center" pl={4} h={20}>
                        <Text size="xs" fw={900} tt="uppercase" c="brand">
                            Geboortedatum
                        </Text>
                        {!user.date_of_birth && !isEditingDateOfBirth && (
                            <ActionIcon
                                type="button"
                                size="sm"
                                onClick={() => setIsEditingDateOfBirth(true)}
                                aria-label="Geboortedatum eenmalig invullen"
                            >
                                <Pen size={14} />
                            </ActionIcon>
                        )}
                    </Group>
                    <Paper p="md" withBorder mih={68}>
                        <Group gap="md" wrap="nowrap" h="100%" align="flex-start">
                            <Text span c="brand" lh={1} mt={isEditingDateOfBirth ? 8 : 2}>
                                <Calendar size={20} />
                            </Text>
                            {!user.date_of_birth && isEditingDateOfBirth ? (
                                <Box
                                    component="form"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        onSaveDateOfBirth();
                                    }}
                                    style={{ flex: 1, minWidth: 0 }}
                                    autoComplete="off"
                                >
                                    <Stack gap={6}>
                                        <Group gap="xs" wrap="nowrap" align="flex-start">
                                            <Box flex={1} miw={0}>
                                                <DateInput
                                                    aria-label="Geboortedatum"
                                                    value={dateOfBirthInput}
                                                    onChange={(val) => setDateOfBirthInput(val)}
                                                    valueFormat="DD-MM-YYYY"
                                                    dateParser={parseNlDate}
                                                    placeholder="dd-mm-jjjj"
                                                    maxDate={new Date()}
                                                    clearable
                                                />
                                            </Box>
                                            <ActionIcon
                                                type="submit"
                                                size="lg"
                                                loading={isPending}
                                                disabled={!dateOfBirthInput}
                                                aria-label="Geboortedatum opslaan"
                                            >
                                                <Save size={16} />
                                            </ActionIcon>
                                            <ActionIcon
                                                type="button"
                                                size="lg"
                                                variant="subtle"
                                                disabled={isPending}
                                                onClick={() => {
                                                    setIsEditingDateOfBirth(false);
                                                    setDateOfBirthInput(null);
                                                }}
                                                aria-label="Annuleren"
                                            >
                                                <X size={16} />
                                            </ActionIcon>
                                        </Group>
                                        <Text size="xs" c="dimmed">
                                            Je kunt je geboortedatum maar een keer invullen. Klopt er later iets niet? Neem dan contact op met het bestuur.
                                        </Text>
                                    </Stack>
                                </Box>
                            ) : (
                                <Text size="sm" fw={700}>
                                    {user.date_of_birth ? formatDate(user.date_of_birth, 'd MMMM yyyy') : 'Niet ingesteld'}
                                </Text>
                            )}
                        </Group>
                    </Paper>
                </Stack>

                <BorrelBarClaimCard initialStatus={borrelBarClaimStatus} />
            </SimpleGrid>
        </Tile>
    );
}
