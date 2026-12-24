import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { Box } from '@mantine/core';
import ReisParticipantDetailIsland from '@/components/islands/beheer/reis/ReisParticipantDetailIsland';
import { getTripActivities } from '@/server/queries/reis/beheer-reis.queries';
import { getBeheerTripById } from '@/server/actions/beheer/reis/beheer-reis-core.actions';
import {
    getTripSignup,
    getTripSignupActivitiesAction,
} from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { getTripGroupsAction } from '@/server/actions/beheer/reis/beheer-reis-groups.actions';
import { safeConsoleError } from '@/server/utils/logger';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

interface PageProps {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    try {
        await requireBeheerFeature('reis');
    } catch {
        return { title: 'Deelnemer Details | SV Salve Mundi' };
    }
    const { id } = await params;
    const signupId = parseInt(id, 10);

    if (!Number.isInteger(signupId) || signupId <= 0) {
        return { title: 'Deelnemer Details | SV Salve Mundi' };
    }

    try {
        const signup = await db.query.trip_signups.findFirst({
            where: eq(schema.trip_signups.id, signupId),
            columns: { first_name: true, last_name: true },
        });

        if (signup) {
            return {
                title: `Deelnemer: ${signup.first_name} ${signup.last_name} | SV Salve Mundi`,
            };
        }
    } catch (error) {
        safeConsoleError('[page.tsx][generateMetadata] ', error);
    }

    return { title: 'Deelnemer Details | SV Salve Mundi' };
}

export default async function ReisParticipantPage({ params, searchParams }: PageProps) {
    await guardBeheerPage('reis');
    const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
    const signupId = parseInt(id, 10);

    if (!Number.isInteger(signupId) || signupId <= 0) {
        notFound();
    }

    const signup = await getTripSignup(signupId);
    if (!signup || !signup.trip_id) {
        notFound();
    }

    const tripId = Number(signup.trip_id);
    const queryTripId =
        typeof resolvedSearchParams.tripId === 'string'
            ? Number(resolvedSearchParams.tripId)
            : NaN;
    const backTripId = Number.isInteger(queryTripId) && queryTripId > 0 ? queryTripId : tripId;

    const [trip, activities, signupActivities, tripGroups] = await Promise.all([
        getBeheerTripById(tripId),
        getTripActivities(tripId),
        getTripSignupActivitiesAction(tripId),
        getTripGroupsAction(tripId),
    ]);

    const assignedRoom = signup.room_id
        ? (tripGroups.find((g) => g.id === signup.room_id && g.type === 'room') ?? null)
        : null;
    const assignedBus = signup.bus_id
        ? (tripGroups.find((g) => g.id === signup.bus_id && g.type === 'bus') ?? null)
        : null;

    const participantActivities = signupActivities
        .filter((sa) => sa.trip_signup_id === signupId && sa.trip_activity_id !== null)
        .map((sa) => sa.trip_activity_id as number);

    return (
        <Box w="100%">
            <ReisParticipantDetailIsland
                initialSignup={signup}
                trip={trip}
                backTripId={backTripId}
                allActivities={activities}
                initialSelectedActivities={participantActivities}
                assignedRoomName={assignedRoom?.name ?? null}
                assignedBusName={assignedBus?.name ?? null}
            />
        </Box>
    );
}
