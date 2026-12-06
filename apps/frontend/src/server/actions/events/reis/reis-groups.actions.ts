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
    getParticipantTripGroupsWithDeps,
    selectParticipantTripGroupWithDeps,
    type GetParticipantTripGroupsResult,
    type ParticipantGroupActionDeps,
    type SelectParticipantTripGroupResult,
} from '@/server/internal/reis/reis-participant-groups';
import { safeConsoleError } from '@/server/utils/logger';

const dbDeps: ParticipantGroupActionDeps = {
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
        return await getParticipantTripGroupsWithDeps(dbDeps, signupId, token);
    } catch (error: unknown) {
        safeConsoleError('[reis-groups.actions.ts][getParticipantTripGroupsAction] Error:', error);
        return {
            success: false,
            error: 'Kon de kamer- en busindeling niet ophalen. Probeer het later opnieuw.',
        };
    }
}

export async function selectParticipantTripGroupAction(
    input: SelectParticipantTripGroupInput
): Promise<SelectParticipantTripGroupResult> {
    try {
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
