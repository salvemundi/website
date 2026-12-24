import Link from '@/components/ui/Link';
import { CheckCircle2, Clock, Home, ShieldAlert } from 'lucide-react';
import { Button, Card, Center, Container, Divider, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';
import { GroupSelector } from '@/components/islands/reis/payment/GroupSelector';
import { AssignedGroupsSummary } from '@/components/islands/reis/shared/AssignedGroupsSummary';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import BackButton from '@/components/ui/BackButton';

export function TripAccessDenied({ error }: { error?: string }) {
    return (
        <PublicPageShell>
            <Container size="sm" py="xl">
                <Stack gap="lg">
                    <BackButton href="/reis" label="Terug naar reis" w="fit-content" />
                    <Center mih="60vh">
                        <Card w="100%" padding="xl" withBorder>
                            <Stack align="center" gap="md" ta="center">
                                <ThemeIcon size="xl" variant="light" color="error">
                                    <ShieldAlert size={32} />
                                </ThemeIcon>

                                <Title order={1} size="h2" c="brand">
                                    Geen toegang
                                </Title>

                                <Text c="dimmed" maw={420}>
                                    {error || 'Deze link is ongeldig of verlopen. Gebruik de link uit je e-mail of log in op je account.'}
                                </Text>

                                <Button
                                    component={Link}
                                    href="/reis"
                                    size="md"
                                    leftSection={<Home size={16} />}
                                >
                                    Terug naar reis
                                </Button>
                            </Stack>
                        </Card>
                    </Center>
                </Stack>
            </Container>
        </PublicPageShell>
    );
}

export function TripWaitlisted() {
    return (
        <PublicPageShell>
            <Container size="sm" py="xl">
                <Stack gap="lg">
                    <BackButton href="/reis" label="Terug naar reis" w="fit-content" />
                    <Center mih="60vh">
                        <Card w="100%" padding="xl" withBorder>
                            <Stack align="center" gap="md" ta="center">
                                <ThemeIcon size="xl" variant="light" color="accent">
                                    <Clock size={32} />
                                </ThemeIcon>

                                <Title order={1} size="h2" c="brand">
                                    Je staat op de wachtlijst
                                </Title>

                                <Text c="dimmed" maw={440}>
                                    Je kunt pas betalen zodra er een plek vrijkomt en je status is aangepast naar &apos;Bevestigd&apos;. Je ontvangt hierover automatisch bericht per e-mail.
                                </Text>

                                <Button
                                    component={Link}
                                    href="/reis"
                                    size="md"
                                    leftSection={<Home size={16} />}
                                >
                                    Terug naar reis
                                </Button>
                            </Stack>
                        </Card>
                    </Center>
                </Stack>
            </Container>
        </PublicPageShell>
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
        <PublicPageShell>
            <Container size={canSelectGroups ? 'lg' : 'sm'} py="xl">
                <Stack gap="xl">
                    <BackButton href="/reis" label="Terug naar reis" w="fit-content" />

                    <Card padding="xl" withBorder>
                        <Stack align="center" gap="md" ta="center">
                            <ThemeIcon size="xl" variant="light" color="success">
                                <CheckCircle2 size={36} />
                            </ThemeIcon>

                            <Title order={1} size="h2" c="brand">
                                Betaling voltooid
                            </Title>

                            <Text c="dimmed" maw={460}>
                                Je hebt de volledige betaling voor <Text span fw={700} c="var(--mantine-color-text)">{tripName}</Text> al voldaan.
                                {canSelectGroups
                                    ? ' Je kunt hieronder nog je kamer- of busvoorkeur doorgeven of wijzigen.'
                                    : ' Je hoeft verder niets te doen. Je hoort binnenkort meer van ons.'}
                            </Text>

                            <Group justify="center" gap="md">
                                <Button
                                    component={Link}
                                    href="/reis"
                                    size="md"
                                    leftSection={<Home size={16} />}
                                >
                                    Terug naar reis
                                </Button>
                                <Button
                                    component={Link}
                                    href="/lidmaatschap"
                                    variant="outline"
                                    size="md"
                                >
                                    Bekijk je lidmaatschap
                                </Button>
                            </Group>
                        </Stack>
                    </Card>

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
        </PublicPageShell>
    );
}
