import type { TripGroupType } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignupStatus } from '@salvemundi/validations/schema/trip.zod';

export type AssignGroupMode = 'beheer' | 'participant';

export interface AssignSignupToGroupInput {
    tripId: number;
    signupId: number;
    type: TripGroupType;
    groupId: number | null;
    mode: AssignGroupMode;
}

export interface LockedTripGroup {
    id: number;
    trip_id: number;
    type: TripGroupType;
    name: string;
    capacity: number;
    is_locked: boolean;
}

export interface AssignableSignup {
    id: number;
    trip_id: number | null;
    status: TripSignupStatus;
    deposit_paid: boolean | null;
    room_id: number | null;
    bus_id: number | null;
}

export interface GroupAssignmentExecutor {
    getSignup: (signupId: number) => Promise<AssignableSignup | null>;
    lockGroup: (groupId: number) => Promise<LockedTripGroup | null>;
    countOccupied: (tripId: number, type: TripGroupType, groupId: number, excludeSignupId: number) => Promise<number>;
    setSignupGroup: (signupId: number, type: TripGroupType, groupId: number | null) => Promise<void>;
}

export type AssignSignupToGroupResult =
    | {
          success: true;
          previousGroupId: number | null;
          newGroupId: number | null;
          overCapacityWarning: boolean;
          occupiedAfter: number | null;
          capacity: number | null;
      }
    | {
          success: false;
          code:
              | 'SIGNUP_NOT_FOUND'
              | 'SIGNUP_WRONG_TRIP'
              | 'SIGNUP_INELIGIBLE_STATUS'
              | 'DEPOSIT_REQUIRED'
              | 'GROUP_NOT_FOUND'
              | 'GROUP_WRONG_TRIP'
              | 'GROUP_WRONG_TYPE'
              | 'GROUP_LOCKED'
              | 'GROUP_FULL';
          error: string;
      };

const RELEASE_GROUP_STATUSES = new Set<TripSignupStatus>(['cancelled', 'waitlist']);

export function shouldReleaseGroupsForStatus(status: TripSignupStatus | undefined): boolean {
    return status !== undefined && RELEASE_GROUP_STATUSES.has(status);
}

export function applyStatusGroupRelease<T extends { status?: TripSignupStatus; room_id?: number | null; bus_id?: number | null }>(
    data: T
): T {
    if (shouldReleaseGroupsForStatus(data.status)) {
        return {
            ...data,
            room_id: null,
            bus_id: null,
        };
    }
    return data;
}

export function checkParticipantGroupEligibility(
    signup: Pick<AssignableSignup, 'status' | 'deposit_paid'>
): { eligible: true } | { eligible: false; code: 'SIGNUP_INELIGIBLE_STATUS' | 'DEPOSIT_REQUIRED'; error: string } {
    if (shouldReleaseGroupsForStatus(signup.status)) {
        return {
            eligible: false,
            code: 'SIGNUP_INELIGIBLE_STATUS',
            error: 'Je kunt geen kamer of bus kiezen zolang je aanmelding geannuleerd is of op de wachtlijst staat.',
        };
    }

    if (signup.deposit_paid !== true) {
        return {
            eligible: false,
            code: 'DEPOSIT_REQUIRED',
            error: 'Je kunt pas een kamer of bus kiezen nadat je aanbetaling is voldaan.',
        };
    }

    return { eligible: true };
}

export async function assignSignupToGroupWithExecutor(
    executor: GroupAssignmentExecutor,
    input: AssignSignupToGroupInput
): Promise<AssignSignupToGroupResult> {
    const { tripId, signupId, type, groupId, mode } = input;
    const typeLabel = type === 'room' ? 'kamer' : 'bus';

    const signup = await executor.getSignup(signupId);
    if (!signup) {
        return { success: false, code: 'SIGNUP_NOT_FOUND', error: 'Aanmelding niet gevonden.' };
    }

    if (signup.trip_id !== tripId) {
        return {
            success: false,
            code: 'SIGNUP_WRONG_TRIP',
            error: 'Deze aanmelding hoort niet bij de geselecteerde reis.',
        };
    }

    const previousGroupId = type === 'room' ? signup.room_id : signup.bus_id;

    if (mode === 'participant') {
        const eligibility = checkParticipantGroupEligibility(signup);
        if (!eligibility.eligible) {
            return {
                success: false,
                code: eligibility.code,
                error: eligibility.error,
            };
        }
    }

    if (groupId === null) {
        if (mode === 'participant' && previousGroupId !== null) {
            const currentGroup = await executor.lockGroup(previousGroupId);
            if (currentGroup?.is_locked) {
                return {
                    success: false,
                    code: 'GROUP_LOCKED',
                    error: `Je ${typeLabel}-indeling is vastgezet door de reiscommissie en kan niet worden gewijzigd.`,
                };
            }
        }

        await executor.setSignupGroup(signupId, type, null);
        return {
            success: true,
            previousGroupId,
            newGroupId: null,
            overCapacityWarning: false,
            occupiedAfter: null,
            capacity: null,
        };
    }

    let currentGroup: LockedTripGroup | null = null;
    let group: LockedTripGroup | null = null;

    if (mode === 'participant' && previousGroupId !== null && previousGroupId !== groupId) {
        if (previousGroupId < groupId) {
            currentGroup = await executor.lockGroup(previousGroupId);
            group = await executor.lockGroup(groupId);
        } else {
            group = await executor.lockGroup(groupId);
            currentGroup = await executor.lockGroup(previousGroupId);
        }

        if (currentGroup?.is_locked) {
            return {
                success: false,
                code: 'GROUP_LOCKED',
                error: `Je ${typeLabel}-indeling is vastgezet door de reiscommissie en kan niet worden gewijzigd.`,
            };
        }
    } else {
        group = await executor.lockGroup(groupId);
    }

    if (!group) {
        return { success: false, code: 'GROUP_NOT_FOUND', error: `De gekozen ${typeLabel} bestaat niet meer.` };
    }

    if (group.trip_id !== tripId) {
        return {
            success: false,
            code: 'GROUP_WRONG_TRIP',
            error: `De gekozen ${typeLabel} hoort niet bij deze reis.`,
        };
    }

    if (group.type !== type) {
        return {
            success: false,
            code: 'GROUP_WRONG_TYPE',
            error: `Ongeldig groepstype: verwacht ${typeLabel}.`,
        };
    }

    if (mode === 'participant' && group.is_locked) {
        return {
            success: false,
            code: 'GROUP_LOCKED',
            error: `Deze ${typeLabel} is vergrendeld door de reiscommissie.`,
        };
    }

    const occupiedExcludingSelf = await executor.countOccupied(tripId, type, groupId, signupId);
    const isOverCapacity = occupiedExcludingSelf >= group.capacity;

    if (mode === 'participant' && isOverCapacity) {
        return {
            success: false,
            code: 'GROUP_FULL',
            error: `Deze ${typeLabel} zit helaas vol (${group.capacity}/${group.capacity}).`,
        };
    }

    await executor.setSignupGroup(signupId, type, groupId);

    return {
        success: true,
        previousGroupId,
        newGroupId: groupId,
        overCapacityWarning: mode === 'beheer' && isOverCapacity,
        occupiedAfter: occupiedExcludingSelf + 1,
        capacity: group.capacity,
    };
}
