import BackButton from '@/components/ui/BackButton';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Center, Container, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { getBeheerTripById, getBeheerTrips } from '@/server/actions/beheer/reis/beheer-reis-core.actions';
import { getTripSignups } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { getTripGroupsAction } from '@/server/actions/beheer/reis/beheer-reis-groups.actions';
import ReisGroupingIsland from '@/components/islands/beheer/reis/ReisGroupingIsland';

interface ReisIndelingPageProps {
    searchParams: Promise<{ tripId?: string | string[] }>;
}

export async function generateMetadata({ searchParams }: ReisIndelingPageProps): Promise<Metadata> {
    const { tripId } = await searchParams;
    const parsedId = typeof tripId === 'string' ? Number(tripId) : NaN;
    const trip = Number.isFinite(parsedId) ? await getBeheerTripById(parsedId).catch(() => null) : null;
    return {
        title: trip?.name ? `${trip.name} - Indeling | SV Salve Mundi` : 'Reis Indeling Beheer | SV Salve Mundi',
    };
}

export default async function ReisIndelingPage({ searchParams }: ReisIndelingPageProps) {
    const { tripId } = await searchParams;
    const trips = await getBeheerTrips();

    if (trips.length === 0) {
        return (
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <Group gap="md" wrap="wrap">
                        <BackButton href="/beheer/reis" />
                        <Title order={1} size="h2" c="brand">
                            Reis Indeling
                        </Title>
                    </Group>
                    <Paper withBorder p="xl">
                        <Center py="xl">
                            <Text fw={700} c="dimmed">
                                Geen reizen gevonden.
                            </Text>
                        </Center>
                    </Paper>
                </Stack>
            </Container>
        );
    }

    const activeTripId = typeof tripId === 'string' ? Number(tripId) : trips[0].id;
    const activeTrip = trips.find((t) => t.id === activeTripId);

    if (!activeTrip) {
        notFound();
    }

    const [signups, groups] = await Promise.all([
        getTripSignups(activeTrip.id),
        getTripGroupsAction(activeTrip.id),
    ]);

    return (
        <ReisGroupingIsland
            trips={trips}
            trip={activeTrip}
            initialGroups={groups}
            initialSignups={signups}
        />
    );
}
