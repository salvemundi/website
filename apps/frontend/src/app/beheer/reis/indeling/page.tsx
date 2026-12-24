import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Center, Container, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getBeheerTripById, getBeheerTrips } from '@/server/actions/beheer/reis/beheer-reis-core.actions';
import { getTripSignups } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { getTripGroupsAction } from '@/server/actions/beheer/reis/beheer-reis-groups.actions';
import ReisGroupingIsland from '@/components/islands/beheer/reis/ReisGroupingIsland';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { resolveSelectedBeheerTrip } from '@/lib/reis/trip-beheer.utils';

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
    await guardBeheerPage('reis');
    const { tripId } = await searchParams;
    const tripIdParam = typeof tripId === 'string' ? tripId : undefined;
    const trips = await getBeheerTrips();

    if (trips.length === 0) {
        return (
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <PageHeader title="Reis Indeling" backHref="/beheer/reis" />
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

    const resolved = resolveSelectedBeheerTrip(trips, tripIdParam);
    if (resolved.notFound || !resolved.selectedTrip) {
        notFound();
    }

    const activeTrip = resolved.selectedTrip;
    const [signups, groups] = await Promise.all([
        getTripSignups(activeTrip.id),
        getTripGroupsAction(activeTrip.id),
    ]);

    return (
        <ReisGroupingIsland
            key={activeTrip.id}
            trips={trips}
            trip={activeTrip}
            isArchived={resolved.isArchived}
            defaultActiveTrip={resolved.activeTrips[0] ?? null}
            initialGroups={groups}
            initialSignups={signups}
        />
    );
}
