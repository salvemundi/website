import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from '@/components/ui/Link';
import { Ticket } from 'lucide-react';
import { Button, Center, Container, Divider, Group, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import BeheerReisSwitcher, { ArchivedTripBanner } from '@/components/ui/beheer/BeheerReisSwitcher';
import ReisMailIsland from '@/components/islands/beheer/reis/ReisMailIsland';
import { getTripsForMail, getTripSignupsForMail } from '@/server/queries/reis/beheer-reis.queries';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { buildBeheerReisHref, resolveSelectedBeheerTrip } from '@/lib/reis/trip-beheer.utils';

interface PageProps {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export const metadata: Metadata = {
    title: 'Reis Mail Beheer | SV Salve Mundi',
};

export default async function ReisMailPage({ searchParams }: PageProps) {
    await guardBeheerPage('reis');
    const resolvedSearchParams = await searchParams;
    const tripIdParam =
        typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;

    const trips = await getTripsForMail();

    if (trips.length === 0) {
        return (
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <PageHeader title="Reis Mail" backHref="/beheer/reis" />

                    <Paper withBorder p="xl">
                        <Center py="xl">
                            <Text fw={700} c="dimmed" fs="italic">
                                Geen reizen gevonden.
                            </Text>
                        </Center>
                    </Paper>
                </Stack>
            </Container>
        );
    }

    const resolved = resolveSelectedBeheerTrip(trips, tripIdParam);
    if (resolved.notFound || !resolved.selectedTrip) {
        notFound();
    }

    const activeTrip = resolved.selectedTrip;
    const signups = await getTripSignupsForMail(activeTrip.id);

    const confirmedCount = signups.filter((s) => s.status === 'confirmed').length;
    const unpaidCount = signups.filter(
        (s) => s.status !== 'cancelled' && !s.full_payment_paid
    ).length;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={`Reis Mail - ${activeTrip.name || 'Onbekende reis'}`}
                    subtitle="Verstuur bulk e-mails naar groepen reizigers"
                    backHref={buildBeheerReisHref('/beheer/reis', activeTrip.id)}
                    actions={
                        <Group gap="md" wrap="wrap">
                            <Paper withBorder px="md" py="xs" visibleFrom="md">
                                <Group gap="md" wrap="nowrap">
                                    <Stack gap={2} align="center" px={4}>
                                        <Text size="xs" c="dimmed" fw={600} lh={1}>
                                            Bevestigde Reizigers
                                        </Text>
                                        <Text size="sm" fw={700} lh={1} c="success">
                                            {confirmedCount}
                                        </Text>
                                    </Stack>
                                    <Divider orientation="vertical" />
                                    <Stack gap={2} align="center" px={4}>
                                        <Text size="xs" c="dimmed" fw={600} lh={1}>
                                            Openstaande Betalingen
                                        </Text>
                                        <Text size="sm" fw={700} lh={1} c="error">
                                            {unpaidCount}
                                        </Text>
                                    </Stack>
                                </Group>
                            </Paper>
                            <Group gap="xs" wrap="wrap">
                                <BeheerReisSwitcher trips={trips} activeTripId={activeTrip.id} />
                                <Button
                                    component={Link}
                                    href={buildBeheerReisHref('/beheer/reis', activeTrip.id)}
                                    size="sm"
                                    leftSection={<Ticket size={14} />}
                                >
                                    Dashboard
                                </Button>
                            </Group>
                        </Group>
                    }
                />

                {resolved.isArchived && (
                    <ArchivedTripBanner
                        trip={activeTrip}
                        defaultActiveTrip={resolved.activeTrips[0] ?? null}
                    />
                )}

                <ReisMailIsland
                    key={activeTrip.id}
                    tripId={activeTrip.id}
                    initialSignups={signups}
                />
            </Stack>
        </Container>
    );
}
