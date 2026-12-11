import React from 'react';
import Link from '@/components/ui/Link';
import { Search, Home, CheckCircle2 } from 'lucide-react';
import { Button, Card, Center, Container, Divider, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';
import { GroupSelector } from '@/components/islands/reis/payment/GroupSelector';
import { AssignedGroupsSummary } from '@/components/islands/reis/shared/AssignedGroupsSummary';

export function TripAccessDenied({ error }: { error?: string }) {
    return (
        <Container size="sm">
            <Center mih="70vh">
                <Stack align="center" gap="lg" ta="center">
                    <ThemeIcon size="xl">
                        <Search size={40} />
                    </ThemeIcon>

                    <Title order={2} fz={{ base: '2rem', sm: '2.5rem' }} tt="uppercase" fs="italic">
                        Toegang Geweigerd
                    </Title>

                    <Text c="dimmed" maw={420} fw={500}>
                        {error || 'Deze link is ongeldig of verlopen. Gebruik de link uit de e-mail of log in op je account.'}
                    </Text>

                    <Button
                        component={Link}
                        href="/reis"
                        size="md"
                        leftSection={<Home size={16} />}
                    >
                        Terug naar Reizen
                    </Button>
                </Stack>
            </Center>
        </Container>
    );
}

export function TripWaitlisted() {
    return (
        <Container size="sm">
            <Center mih="70vh">
                <Stack align="center" gap="lg" ta="center">
                    <ThemeIcon size="xl" color="accent">
                        <Search size={40} />
                    </ThemeIcon>

                    <Title order={2} fz={{ base: '2rem', sm: '2.5rem' }} tt="uppercase" fs="italic">
                        Wachtlijst
                    </Title>

                    <Text c="dimmed" maw={420} fw={500}>
                        Je staat momenteel op de wachtlijst voor deze reis. Je kunt pas betalen zodra er een plek vrijkomt en je status is aangepast naar &apos;Geregistreerd&apos;.
                    </Text>

                    <Button
                        component={Link}
                        href="/reis"
                        size="md"
                        leftSection={<Home size={16} />}
                    >
                        Terug naar Reizen
                    </Button>
                </Stack>
            </Center>
        </Container>
    );
}

interface TripAlreadyPaidProps {
    tripName: string;
    signupId?: number;
    token?: string;
    groupsData?: ParticipantTripGroupsData | null;
}

export function TripAlreadyPaid({ tripName, signupId, token, groupsData = null }: TripAlreadyPaidProps) {
    const canSelectGroups = Boolean(
        signupId &&
        groupsData?.allowGroupSelection &&
        groupsData.hasSelectableGroups
    );

    return (
        <Container size={canSelectGroups ? 'lg' : 'sm'} py="xl">
            <Stack gap="xl">
                <Center mih={groupsData ? undefined : '70vh'}>
                    <Stack align="center" gap="lg" ta="center">
                        <ThemeIcon size="xl" color="success">
                            <CheckCircle2 size={40} />
                        </ThemeIcon>

                        <Title order={1} fz={{ base: '2rem', sm: '2.5rem' }} tt="uppercase" fs="italic">
                            Betaling voltooid
                        </Title>

                        <Text c="dimmed" maw={460}>
                            Je hebt de volledige betaling voor de reis naar <Text span fw={700} c="var(--mantine-color-text)">{tripName}</Text> al voldaan.
                            {canSelectGroups
                                ? ' Je kunt hieronder nog je kamer- of busvoorkeur doorgeven of wijzigen.'
                                : ' Je hoeft verder niets te doen! Je hoort binnenkort meer van ons.'}
                        </Text>

                        <Group justify="center" gap="md">
                            <Button
                                component={Link}
                                href="/reis"
                                size="md"
                                leftSection={<Home size={16} />}
                            >
                                Terug naar Reizen
                            </Button>
                            <Button
                                component={Link}
                                href="/lidmaatschap"
                                size="md"
                            >
                                Bekijk je lidmaatschap
                            </Button>
                        </Group>
                    </Stack>
                </Center>

                {groupsData && (
                    <Card padding="xl" withBorder>
                        <Stack gap="md">
                            <Title order={2} size="h3" c="brand">
                                {groupsData.isBusTrip ? 'Kamer- & busindeling' : 'Kamerindeling'}
                            </Title>
                            <Divider />
                            {canSelectGroups && signupId ? (
                                <GroupSelector
                                    signupId={signupId}
                                    token={token}
                                    initialData={groupsData}
                                />
                            ) : (
                                <AssignedGroupsSummary groupsData={groupsData} />
                            )}
                        </Stack>
                    </Card>
                )}
            </Stack>
        </Container>
    );
}
