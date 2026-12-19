import type { Metadata } from 'next';
import ReisMailIsland from '@/components/islands/beheer/reis/ReisMailIsland';
import { notFound } from 'next/navigation';
import { type Trip, type TripSignup } from '@salvemundi/validations';
import Link from '@/components/ui/Link';
import { Ticket } from 'lucide-react';
import { Button, Center, Container, Divider, Group, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getTripsForMail, getTripSignupsForMail } from '@/server/queries/reis/beheer-reis.queries';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

interface PageProps {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export const metadata: Metadata = {
    title: 'Reis Mail Beheer | SV Salve Mundi'
};

export default async function ReisMailPage({ searchParams }: PageProps) {
    await guardBeheerPage('reis');
    const resolvedSearchParams = await searchParams;
    const tripIdParam = typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;

    const tripsRaw = await getTripsForMail();
    const trips = tripsRaw as unknown as Trip[];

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

    const activeTripId = tripIdParam ? Number(tripIdParam) : (trips[0].id as number);
    const activeTrip = trips.find(t => t.id === activeTripId);

    if (!activeTrip) {
        notFound();
    }

    const signupsRaw = await getTripSignupsForMail(activeTripId);
    const signups = signupsRaw as unknown as TripSignup[];

    const confirmedCount = signups.filter(s => s.status === 'confirmed').length;
    const unpaidCount = signups.filter(s => s.status !== 'cancelled' && !s.full_payment_paid).length;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={`Reis Mail - ${activeTrip.name}`}
                    subtitle="Verstuur bulk e-mails naar groepen reizigers"
                    backHref="/beheer/reis"
                    actions={
                        <Group gap="md" wrap="wrap">
                            <Paper withBorder px="md" py="xs" visibleFrom="md">
                                <Group gap="md" wrap="nowrap">
                                    <Stack gap={2} align="center" px={4}>
                                        <Text size="xs" c="dimmed" fw={600} lh={1}>Bevestigde Reizigers</Text>
                                        <Text size="sm" fw={700} lh={1} c="success">{confirmedCount}</Text>
                                    </Stack>
                                    <Divider orientation="vertical" />
                                    <Stack gap={2} align="center" px={4}>
                                        <Text size="xs" c="dimmed" fw={600} lh={1}>Openstaande Betalingen</Text>
                                        <Text size="sm" fw={700} lh={1} c="error">{unpaidCount}</Text>
                                    </Stack>
                                </Group>
                            </Paper>
                            <Button
                                component={Link}
                                href={`/beheer/reis?tripId=${activeTripId}`}
                                size="sm"
                                leftSection={<Ticket size={14} />}
                            >
                                Dashboard
                            </Button>
                        </Group>
                    }
                />

                <ReisMailIsland
                    trips={trips}
                    initialSignups={signups}
                    initialSelectedTripId={activeTripId}
                />
            </Stack>
        </Container>
    );
}