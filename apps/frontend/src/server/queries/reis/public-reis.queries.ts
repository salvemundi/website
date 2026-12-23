import 'server-only';

import {
    type ReisSiteSettings,
    type Trip,
    type TripSignup,
} from '@salvemundi/validations';
import { type TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import { db, schema } from '@salvemundi/db';
import { eq, inArray, count, lt, desc, and, or, isNull } from 'drizzle-orm';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { fetchSelectedSignupActivitiesDb, fetchTripSignupByIdDb, fetchUserSignupStatusDb } from '@/server/internal/reis/reis-signup-db.utils';
import { fetchPublicTripsDb, fetchTripByIdDb } from '@/server/internal/reis/reis-trip-db.utils';
import { fetchTripActivitiesByTripIdDb } from '@/server/internal/reis/reis-activity-db.utils';
import { validateTripSignupAccess } from '@/server/internal/reis/reis-access';
import {
    assignSignupToGroup,
    fetchActiveTripGroupOccupancyDb,
    fetchTripGroupsDb,
} from '@/server/internal/reis/reis-group-db.utils';
import {
    getParticipantTripGroupsWithDeps,
    type GetParticipantTripGroupsResult,
    type ParticipantGroupActionDeps,
} from '@/server/internal/reis/reis-participant-groups';
import { fetchUserProfileByEmailDb, type UserProfile } from '@/server/internal/leden/leden-db.utils';
import { safeConsoleError } from '@/server/utils/logger';
import { getFeatureFlagSettings } from '@/server/queries/beheer/feature-flags.queries';
import { toLocalISOString } from '@/lib/utils/date-utils';
import { buildInitialActivitySelections, type ActivitySelection } from '@/lib/reis';

export async function getCurrentUserProfileAction(): Promise<
    { success: true; data: UserProfile } | { success: false; error: string }
> {
    const session = await getEnrichedSession();
    if (!session) return { success: false, error: 'Niet ingelogd' };

    const userEmail = session.user.email.toLowerCase();
    if (!userEmail) return { success: false, error: 'Geen e-mailadres gevonden in sessie' };

    const user = await fetchUserProfileByEmailDb(userEmail);
    if (!user) {
        return { success: false, error: 'Gebruiker niet gevonden in systeem' };
    }

    return { success: true, data: user };
}

export async function getReisSiteSettings(): Promise<(ReisSiteSettings & { canToggleVisibility?: boolean }) | null> {
    const settings = await getFeatureFlagSettings('/reis');
    return {
        id: 'reis',
        show: settings.show,
        disabled_message: settings.disabled_message,
        canToggleVisibility: settings.canToggleVisibility,
    };
}

export async function getUpcomingTrips(): Promise<Trip[]> {
    const data = await fetchPublicTripsDb();

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return data.filter((trip: Trip) => {
        if (trip.end_date) {
            const endDate = new Date(trip.end_date);
            endDate.setHours(23, 59, 59, 999);
            return endDate >= today;
        }

        const dateStr = trip.start_date;
        if (!dateStr) return false;
        const eventDate = new Date(dateStr);
        eventDate.setHours(23, 59, 59, 999);
        return eventDate >= today;
    });
}

export async function getTripParticipantsCount(tripId: number): Promise<number> {
    try {
        const rows = await db
            .select({ count: count() })
            .from(schema.trip_signups)
            .where(
                and(
                    eq(schema.trip_signups.trip_id, tripId),
                    inArray(schema.trip_signups.status, ['registered', 'confirmed'])
                )
            );
        return rows[0]?.count ?? 0;
    } catch (error: unknown) {
        safeConsoleError(`[public-reis.queries.ts][getTripParticipantsCount] Failed to get participant count for trip ${tripId}:`, error);
        return 0;
    }
}

export async function getUserTripSignup(tripId: number): Promise<TripSignup | null> {
    const session = await getEnrichedSession();
    if (!session) return null;
    return fetchUserSignupStatusDb(session.user.id, tripId);
}

export async function getUserTripSelectedActivities(
    signupId: number,
    tripId: number
): Promise<TripActivity[]> {
    try {
        const [allActivities, selectedRows] = await Promise.all([
            fetchTripActivitiesByTripIdDb(tripId),
            fetchSelectedSignupActivitiesDb(signupId),
        ]);
        const selectedIds = new Set(
            selectedRows
                .map((row) => Number(row.trip_activity_id))
                .filter((id) => Number.isInteger(id) && id > 0)
        );
        return allActivities.filter((activity) => activity.is_active && selectedIds.has(activity.id));
    } catch (error: unknown) {
        safeConsoleError(`[public-reis.queries.ts][getUserTripSelectedActivities] Error for signup ${signupId}:`, error);
        return [];
    }
}

export async function getLatestPastTrip(): Promise<Trip | null> {
    try {
        const todayStr = new Date().toISOString().split('T')[0];

        const data = await db
            .select({ trip: schema.trips, image_type: schema.directus_files.type })
            .from(schema.trips)
            .leftJoin(schema.directus_files, eq(schema.trips.image, schema.directus_files.id))
            .where(
                and(
                    or(eq(schema.trips.status, 'published'), isNull(schema.trips.status)),
                    lt(schema.trips.end_date, todayStr)
                )
            )
            .orderBy(desc(schema.trips.end_date))
            .limit(1);

        if (data.length === 0) return null;

        const { trip, image_type } = data[0];
        return {
            id: Number(trip.id),
            name: trip.name ?? '',
            description: trip.description,
            image: trip.image ? (image_type ? { id: trip.image, type: image_type } : trip.image) : null,
            start_date: toLocalISOString(trip.start_date),
            end_date: toLocalISOString(trip.end_date),
            registration_start_date: toLocalISOString(trip.registration_start_date, true),
            registration_open: Boolean(trip.registration_open),
            max_participants: trip.max_participants !== null ? Number(trip.max_participants) : 0,
            max_crew: trip.max_crew !== null ? Number(trip.max_crew) : 0,
            base_price: trip.base_price !== null ? Number(trip.base_price) : 0,
            crew_discount: trip.crew_discount !== null ? Number(trip.crew_discount) : 0,
            deposit_amount: trip.deposit_amount !== null ? Number(trip.deposit_amount) : 0,
            is_bus_trip: Boolean(trip.is_bus_trip),
            allow_deposit_payments: Boolean(trip.allow_deposit_payments),
            allow_final_payments: Boolean(trip.allow_final_payments),
            allow_group_selection: Boolean(trip.allow_group_selection),
            show_group_members: Boolean(trip.show_group_members),
            status: trip.status === 'draft' || trip.status === 'archived' ? trip.status : 'published',
            created_at: trip.created_at ? toLocalISOString(trip.created_at, true) : null,
            updated_at: trip.updated_at ? toLocalISOString(trip.updated_at, true) : null,
        };
    } catch (error: unknown) {
        safeConsoleError('[public-reis.queries.ts][getLatestPastTrip] Error:', error);
        return null;
    }
}

const participantGroupDeps: ParticipantGroupActionDeps = {
    validateAccess: validateTripSignupAccess,
    fetchTrip: fetchTripByIdDb,
    fetchGroups: fetchTripGroupsDb,
    fetchOccupancySignups: fetchActiveTripGroupOccupancyDb,
    assignGroup: assignSignupToGroup,
    fetchFreshSignup: fetchTripSignupByIdDb,
};

export async function getParticipantTripGroupsAction(
    signupId: number,
    token?: string
): Promise<GetParticipantTripGroupsResult> {
    try {
        return await getParticipantTripGroupsWithDeps(participantGroupDeps, signupId, token);
    } catch (error: unknown) {
        safeConsoleError('[public-reis.queries.ts][getParticipantTripGroupsAction] Error:', error);
        return {
            success: false,
            error: 'Kon de kamer- en busindeling niet ophalen. Probeer het later opnieuw.',
        };
    }
}

export type GetTripSignupByTokenResult =
    | {
          success: true;
          data: {
              signup: TripSignup;
              trip: Trip;
              allActivities: TripActivity[];
              selectedActivities: TripActivity[];
              initialActivitySelections: ActivitySelection[];
          };
      }
    | {
          success: false;
          error?: string;
          data?: undefined;
      };

export async function getTripSignupByToken(signupId: number, token?: string): Promise<GetTripSignupByTokenResult> {
    try {
        const access = await validateTripSignupAccess(signupId, token);
        if (!access.authorized) return { success: false, error: access.error };

        const signup = access.signup;
        if (!signup.trip_id) return { success: false, error: 'Reisgegevens niet gekoppeld aan inschrijving.' };

        const [trip, allActivities, selectedActivitiesRaw] = await Promise.all([
            fetchTripByIdDb(signup.trip_id),
            fetchTripActivitiesByTripIdDb(signup.trip_id),
            fetchSelectedSignupActivitiesDb(signupId),
        ]);

        if (!trip) return { success: false, error: 'Reisgegevens niet gevonden.' };

        const activeActivities = allActivities.filter((a) => a.is_active);
        const initialActivitySelections = buildInitialActivitySelections(selectedActivitiesRaw, activeActivities);
        const selectedActivityIds = new Set(initialActivitySelections.map((s) => s.activityId));
        const selectedActivities = activeActivities.filter((a) => selectedActivityIds.has(a.id));

        return {
            success: true,
            data: {
                signup,
                trip,
                allActivities: activeActivities,
                selectedActivities,
                initialActivitySelections,
            },
        };
    } catch (error: unknown) {
        safeConsoleError('[public-reis.queries.ts][getTripSignupByToken] Error:', error);
        return { success: false, error: 'Er is een fout opgetreden bij het ophalen van je gegevens. Probeer het later opnieuw.' };
    }
}

export async function resolvePaymentPageSignup(
    signupId: number | null,
    token?: string
): Promise<GetTripSignupByTokenResult> {
    if (signupId !== null) {
        return getTripSignupByToken(signupId, token);
    }

    const session = await getEnrichedSession();
    if (!session) {
        return {
            success: false,
            error: 'Log in met je Salve Mundi-account of open de persoonlijke betaallink uit je e-mail.',
        };
    }

    const upcomingTrips = await getUpcomingTrips();
    for (const trip of upcomingTrips) {
        const userSignup = await fetchUserSignupStatusDb(session.user.id, trip.id);
        if (userSignup && userSignup.status !== 'cancelled') {
            return getTripSignupByToken(userSignup.id);
        }
    }

    return {
        success: false,
        error: 'Er is geen actieve reisaanmelding gevonden voor je account.',
    };
}
