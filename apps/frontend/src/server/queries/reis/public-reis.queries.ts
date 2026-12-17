import 'server-only';

import {
    tripSchema,
    type ReisSiteSettings,
    type Trip,
    type TripSignup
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
import { fetchUserProfileByEmailDb } from '@/server/internal/leden/leden-db.utils';
import { safeConsoleError } from '@/server/utils/logger';
import { getFeatureFlagSettings } from '@/server/queries/beheer/feature-flags.queries';

export async function getCurrentUserProfileAction(): Promise<{ success: boolean; data?: unknown; error?: string }> {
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
        canToggleVisibility: settings.canToggleVisibility
    };
}

export async function getUpcomingTrips(): Promise<Trip[]> {
    const data = await fetchPublicTripsDb();

    const parsed = tripSchema.array().safeParse(data);
    if (!parsed.success) {
        safeConsoleError('[public-reis.queries.ts][getUpcomingTrips] Failed to parse trips:', parsed.error);
        return data;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return parsed.data.filter((trip: Trip) => {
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
        const formattedTrip = {
            ...trip,
            max_participants: trip.max_participants !== null ? Number(trip.max_participants) : 0,
            max_crew: trip.max_crew !== null ? Number(trip.max_crew) : 0,
            base_price: trip.base_price !== null ? String(trip.base_price) : '0',
            crew_discount: trip.crew_discount !== null ? String(trip.crew_discount) : '0',
            deposit_amount: trip.deposit_amount !== null ? String(trip.deposit_amount) : '0',
            registration_open: !!trip.registration_open,
            is_bus_trip: !!trip.is_bus_trip,
            allow_final_payments: !!trip.allow_final_payments,
            image: trip.image ? (image_type ? { id: trip.image, type: image_type } : trip.image) : null,
        };

        const parsed = tripSchema.safeParse(formattedTrip);
        if (!parsed.success) {
            safeConsoleError('[public-reis.queries.ts][getLatestPastTrip] Failed to parse trip:', parsed.error);
            return tripSchema.parse(formattedTrip);
        }

        return parsed.data;
    } catch (error) {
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
            fetchSelectedSignupActivitiesDb(signupId)
        ]);

        if (!trip) return { success: false, error: 'Reisgegevens niet gevonden.' };

        const activeActivities = allActivities.filter(a => a.is_active);
        const selectedActivityIds = new Set(selectedActivitiesRaw.map(s => Number(s.trip_activity_id)));
        const selectedActivities = activeActivities.filter(a => selectedActivityIds.has(a.id));

        return {
            success: true,
            data: {
                signup,
                trip,
                allActivities: activeActivities,
                selectedActivities
            }
        };
    } catch (error: unknown) {
        safeConsoleError('[public-reis.queries.ts][getTripSignupByToken] Error:', error);
        return { success: false, error: 'Er is een fout opgetreden bij het ophalen van je gegevens. Probeer het later opnieuw.' };
    }
}
