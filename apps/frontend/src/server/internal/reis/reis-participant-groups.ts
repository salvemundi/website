import type { Trip, TripGroup, TripGroupType } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup, TripSignupStatus } from '@salvemundi/validations/schema/trip.zod';
import {
    selectParticipantTripGroupSchema,
    type SelectParticipantTripGroupInput,
} from '@salvemundi/validations/schema/trip.zod';
import {
    checkParticipantGroupEligibility,
    type AssignSignupToGroupInput,
    type AssignSignupToGroupResult,
} from './reis-group-assignment';

export interface ParticipantTripGroupDto {
    id: number;
    type: TripGroupType;
    name: string;
    capacity: number;
    occupiedCount: number;
    notes: string | null;
    isLocked: boolean;
    isCurrent: boolean;
    members: string[];
}

export interface ParticipantAssignedGroupSummary {
    id: number;
    name: string;
    notes: string | null;
    isLocked: boolean;
}

export interface ParticipantTripGroupsData {
    allowGroupSelection: boolean;
    showGroupMembers: boolean;
    isBusTrip: boolean;
    currentRoomId: number | null;
    currentBusId: number | null;
    currentRoom: ParticipantAssignedGroupSummary | null;
    currentBus: ParticipantAssignedGroupSummary | null;
    roomLockedByCommittee: boolean;
    busLockedByCommittee: boolean;
    rooms: ParticipantTripGroupDto[];
    buses: ParticipantTripGroupDto[];
    hasSelectableGroups: boolean;
}

export interface MinimalOccupancySignup {
    id: number;
    first_name: string;
    last_name: string;
    status: TripSignupStatus;
    room_id: number | null;
    bus_id: number | null;
}

export type ParticipantGroupsTripContext = Pick<
    Trip,
    'id' | 'is_bus_trip' | 'allow_group_selection' | 'show_group_members'
>;

export type ParticipantGroupsSignupContext = Pick<
    TripSignup,
    'id' | 'trip_id' | 'status' | 'deposit_paid' | 'room_id' | 'bus_id'
>;

export type GetParticipantTripGroupsResult =
    | { success: true; data: ParticipantTripGroupsData }
    | { success: false; error: string };

export type ParticipantGroupErrorCode =
    | Extract<AssignSignupToGroupResult, { success: false }>['code']
    | 'SELECTION_CLOSED'
    | 'VALIDATION_ERROR'
    | 'UNAUTHORIZED'
    | 'BUS_NOT_ENABLED';

export type SelectParticipantTripGroupResult =
    | { success: true; data: ParticipantTripGroupsData }
    | {
          success: false;
          error: string;
          code?: ParticipantGroupErrorCode;
          data?: ParticipantTripGroupsData;
      };

const INELIGIBLE_STATUSES = new Set<TripSignupStatus>(['cancelled', 'waitlist']);

function formatFullName(firstName: string, lastName: string): string {
    return `${firstName.trim()} ${lastName.trim()}`.trim();
}

export function projectParticipantTripGroups(params: {
    trip: ParticipantGroupsTripContext;
    signup: ParticipantGroupsSignupContext;
    groups: readonly TripGroup[];
    signups: readonly MinimalOccupancySignup[];
}): ParticipantTripGroupsData {
    const { trip, signup, groups, signups } = params;
    const isBusTrip = trip.is_bus_trip === true;
    const allowGroupSelection = trip.allow_group_selection === true;
    const showGroupMembers = trip.show_group_members !== false;

    const activeSignups = signups.filter((s) => !INELIGIBLE_STATUSES.has(s.status));

    const roomOccupants = new Map<number, string[]>();
    const busOccupants = new Map<number, string[]>();

    for (const s of activeSignups) {
        const fullName = formatFullName(s.first_name, s.last_name);
        if (s.room_id !== null) {
            const list = roomOccupants.get(s.room_id) ?? [];
            list.push(fullName);
            roomOccupants.set(s.room_id, list);
        }
        if (isBusTrip && s.bus_id !== null) {
            const list = busOccupants.get(s.bus_id) ?? [];
            list.push(fullName);
            busOccupants.set(s.bus_id, list);
        }
    }

    const projectByType = (
        type: TripGroupType,
        currentGroupId: number | null,
        occupantsMap: Map<number, string[]>
    ): {
        items: ParticipantTripGroupDto[];
        current: ParticipantAssignedGroupSummary | null;
        lockedByCommittee: boolean;
    } => {
        const items: ParticipantTripGroupDto[] = [];
        let current: ParticipantAssignedGroupSummary | null = null;
        let lockedByCommittee = false;

        for (const group of groups) {
            if (group.type !== type) continue;

            const isCurrent = currentGroupId !== null && group.id === currentGroupId;

            if (group.is_locked && !isCurrent) {
                continue;
            }

            const occupantNames = occupantsMap.get(group.id) ?? [];

            const dto: ParticipantTripGroupDto = {
                id: group.id,
                type: group.type,
                name: group.name,
                capacity: group.capacity,
                occupiedCount: occupantNames.length,
                notes: group.notes ?? null,
                isLocked: group.is_locked,
                isCurrent,
                members: showGroupMembers ? [...occupantNames] : [],
            };

            items.push(dto);

            if (isCurrent) {
                current = {
                    id: group.id,
                    name: group.name,
                    notes: group.notes ?? null,
                    isLocked: group.is_locked,
                };
                if (group.is_locked) {
                    lockedByCommittee = true;
                }
            }
        }

        return { items, current, lockedByCommittee };
    };

    const roomProjection = projectByType('room', signup.room_id, roomOccupants);
    const busProjection = isBusTrip
        ? projectByType('bus', signup.bus_id, busOccupants)
        : { items: [], current: null, lockedByCommittee: false };

    const hasSelectableGroups =
        roomProjection.items.length > 0 || (isBusTrip && busProjection.items.length > 0);

    return {
        allowGroupSelection,
        showGroupMembers,
        isBusTrip,
        currentRoomId: roomProjection.current?.id ?? null,
        currentBusId: isBusTrip ? (busProjection.current?.id ?? null) : null,
        currentRoom: roomProjection.current,
        currentBus: busProjection.current,
        roomLockedByCommittee: roomProjection.lockedByCommittee,
        busLockedByCommittee: busProjection.lockedByCommittee,
        rooms: roomProjection.items,
        buses: busProjection.items,
        hasSelectableGroups,
    };
}

export interface ParticipantGroupActionDeps {
    validateAccess: (
        signupId: number,
        token?: string
    ) => Promise<
        | { authorized: true; signup: ParticipantGroupsSignupContext }
        | { authorized: false; error: string }
    >;
    fetchTrip: (tripId: number) => Promise<ParticipantGroupsTripContext | null>;
    fetchGroups: (tripId: number) => Promise<TripGroup[]>;
    fetchOccupancySignups: (tripId: number) => Promise<MinimalOccupancySignup[]>;
    assignGroup: (input: AssignSignupToGroupInput) => Promise<AssignSignupToGroupResult>;
    fetchFreshSignup: (signupId: number) => Promise<ParticipantGroupsSignupContext | null>;
}

export async function getParticipantTripGroupsWithDeps(
    deps: Pick<ParticipantGroupActionDeps, 'validateAccess' | 'fetchTrip' | 'fetchGroups' | 'fetchOccupancySignups'>,
    signupId: number,
    token?: string
): Promise<GetParticipantTripGroupsResult> {
    const access = await deps.validateAccess(signupId, token);
    if (!access.authorized) {
        return { success: false, error: access.error };
    }

    const { signup } = access;
    if (!signup.trip_id) {
        return { success: false, error: 'Reisgegevens niet gekoppeld aan inschrijving.' };
    }

    const eligibility = checkParticipantGroupEligibility(signup);
    if (!eligibility.eligible) {
        return {
            success: false,
            error: eligibility.error,
        };
    }

    const [trip, groups, signups] = await Promise.all([
        deps.fetchTrip(signup.trip_id),
        deps.fetchGroups(signup.trip_id),
        deps.fetchOccupancySignups(signup.trip_id),
    ]);

    if (!trip) {
        return { success: false, error: 'Reisgegevens niet gevonden.' };
    }

    const data = projectParticipantTripGroups({ trip, signup, groups, signups });
    return { success: true, data };
}

export async function selectParticipantTripGroupWithDeps(
    deps: ParticipantGroupActionDeps,
    rawInput: SelectParticipantTripGroupInput
): Promise<SelectParticipantTripGroupResult> {
    const validated = selectParticipantTripGroupSchema.safeParse(rawInput);
    if (!validated.success) {
        return {
            success: false,
            code: 'VALIDATION_ERROR',
            error: 'Ongeldige keuze voor kamer of bus.',
        };
    }

    const { signupId, type, groupId, token } = validated.data;

    const access = await deps.validateAccess(signupId, token);
    if (!access.authorized) {
        return {
            success: false,
            code: 'UNAUTHORIZED',
            error: access.error,
        };
    }

    const { signup } = access;
    if (!signup.trip_id) {
        return {
            success: false,
            code: 'SIGNUP_WRONG_TRIP',
            error: 'Reisgegevens niet gekoppeld aan inschrijving.',
        };
    }

    const eligibility = checkParticipantGroupEligibility(signup);
    if (!eligibility.eligible) {
        return {
            success: false,
            code: eligibility.code,
            error: eligibility.error,
        };
    }

    const trip = await deps.fetchTrip(signup.trip_id);
    if (!trip) {
        return {
            success: false,
            code: 'SIGNUP_WRONG_TRIP',
            error: 'Reisgegevens niet gevonden.',
        };
    }

    if (trip.allow_group_selection !== true) {
        return {
            success: false,
            code: 'SELECTION_CLOSED',
            error: 'De kamer- en buskeuze is op dit moment gesloten.',
        };
    }

    if (type === 'bus' && trip.is_bus_trip !== true) {
        return {
            success: false,
            code: 'BUS_NOT_ENABLED',
            error: 'Deze reis heeft geen busindeling.',
        };
    }

    const assignResult = await deps.assignGroup({
        tripId: signup.trip_id,
        signupId: signup.id,
        type,
        groupId,
        mode: 'participant',
    });

    const [freshSignup, groups, signups] = await Promise.all([
        deps.fetchFreshSignup(signup.id),
        deps.fetchGroups(signup.trip_id),
        deps.fetchOccupancySignups(signup.trip_id),
    ]);

    const projected = projectParticipantTripGroups({
        trip,
        signup: freshSignup ?? signup,
        groups,
        signups,
    });

    if (!assignResult.success) {
        const typeLabel = type === 'room' ? 'Kamer' : 'Bus';
        const errorMessage =
            assignResult.code === 'GROUP_FULL'
                ? `${typeLabel} is net volgeraakt. Kies een andere optie.`
                : assignResult.error;

        return {
            success: false,
            code: assignResult.code,
            error: errorMessage,
            data: projected,
        };
    }

    return {
        success: true,
        data: projected,
    };
}
