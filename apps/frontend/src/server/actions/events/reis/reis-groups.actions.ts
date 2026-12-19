'use server';

import { revalidatePath } from 'next/cache';
import type { SelectParticipantTripGroupInput } from '@salvemundi/validations/schema/trip.zod';
import { validateTripSignupAccess } from '@/server/internal/reis/reis-access';
import { fetchTripByIdDb } from '@/server/internal/reis/reis-trip-db.utils';
import { fetchTripSignupByIdDb } from '@/server/internal/reis/reis-signup-db.utils';
import {
    assignSignupToGroup,
    fetchActiveTripGroupOccupancyDb,
    fetchTripGroupsDb,
} from '@/server/internal/reis/reis-group-db.utils';
import {
    selectParticipantTripGroupWithDeps,
    type ParticipantGroupActionDeps,
    type SelectParticipantTripGroupResult,
} from '@/server/internal/reis/reis-participant-groups';
import { checkRateLimit } from '@/server/utils/ratelimit';
import { safeConsoleError } from '@/server/utils/logger';

const dbDeps: ParticipantGroupActionDeps = {
    validateAccess: validateTripSignupAccess,
    fetchTrip: fetchTripByIdDb,
    fetchGroups: fetchTripGroupsDb,
    fetchOccupancySignups: fetchActiveTripGroupOccupancyDb,
    assignGroup: assignSignupToGroup,
    fetchFreshSignup: fetchTripSignupByIdDb,
};

export async function selectParticipantTripGroupAction(
    input: SelectParticipantTripGroupInput
): Promise<SelectParticipantTripGroupResult> {
    try {
        const rateLimitResult = await checkRateLimit('reis-select-group', 20, 60, 'Te veel verzoeken. Probeer het over een minuut opnieuw.');
        if (!rateLimitResult.success) {
            return { success: false, error: rateLimitResult.error };
        }

        const result = await selectParticipantTripGroupWithDeps(dbDeps, input);
        if (result.success) {
            revalidatePath('/reis');
            revalidatePath('/reis/betalen/restbetaling');
        }
        return result;
    } catch (error: unknown) {
        safeConsoleError('[reis-groups.actions.ts][selectParticipantTripGroupAction] Error:', error);
        return {
            success: false,
            error: 'Opslaan van je kamer- of buskeuze is mislukt. Probeer het opnieuw.',
        };
    }
}
