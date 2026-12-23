import type { Metadata } from 'next';
import { Center, Container, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import ReisActivitiesIsland from '@/components/islands/beheer/reis/ReisActivitiesIsland';
import type { Signup } from '@/components/islands/beheer/reis/ReisActivitySignupsModal';
import { getTrips, getTripActivities } from '@/server/queries/reis/beheer-reis.queries';
import { notFound } from 'next/navigation';
import { getTripSignupActivitiesAction } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { resolveSelectedBeheerTrip } from '@/lib/reis/trip-beheer.utils';

interface PageProps {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
    const resolvedSearchParams = await searchParams;
    const tripIdParam =
        typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;
    const defaultTitle = 'Reis activiteiten beheer | SV Salve Mundi';

    if (!tripIdParam) {
        return { title: defaultTitle };
    }

    const tripId = Number(tripIdParam);
    if (!Number.isFinite(tripId) || !Number.isInteger(tripId) || tripId <= 0) {
        return { title: defaultTitle };
    }

    try {
        await requireBeheerFeature('reis');
        const trip = await db.query.trips.findFirst({
            where: eq(schema.trips.id, tripId),
            columns: { name: true },
        });
        if (trip?.name) {
            return { title: `${trip.name} - Activiteiten | SV Salve Mundi` };
        }
    } catch {
        return { title: defaultTitle };
    }

    return { title: defaultTitle };
}

export default async function ReisActiviteitenPage({ searchParams }: PageProps) {
    await guardBeheerPage('reis');
    const resolvedSearchParams = await searchParams;
    const tripIdParam =
        typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;

    const trips = await getTrips();

    if (trips.length === 0) {
        return (
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <PageHeader title="Reis Activiteiten" backHref="/beheer/reis" />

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
    const [activities, allSignups] = await Promise.all([
        getTripActivities(activeTrip.id),
        getTripSignupActivitiesAction(activeTrip.id),
    ]);

    const signupsByActivity = new Map<number, Signup[]>();

    allSignups.forEach((s) => {
        const activityId = s.trip_activity_id;
        if (!activityId) return;

        const existing = signupsByActivity.get(activityId);
        if (existing) {
            existing.push(s);
        } else {
            signupsByActivity.set(activityId, [s]);
        }
    });

    const signupsByActivityObj = Object.fromEntries(signupsByActivity.entries());

    return (
        <ReisActivitiesIsland
            key={activeTrip.id}
            initialTrips={trips}
            activeTrip={activeTrip}
            isArchived={resolved.isArchived}
            defaultActiveTrip={resolved.activeTrips[0] ?? null}
            initialActivities={activities}
            initialSignupsByActivity={signupsByActivityObj}
        />
    );
}
