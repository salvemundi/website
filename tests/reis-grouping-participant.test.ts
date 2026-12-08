import { describe, expect, test } from 'bun:test';
import type { TripGroup } from '@salvemundi/validations/schema/beheer-trip.zod';
import {
    assignSignupToGroupWithExecutor,
    type AssignableSignup,
    type GroupAssignmentExecutor,
    type LockedTripGroup,
} from '../apps/frontend/src/server/internal/reis/reis-group-assignment';
import {
    getParticipantTripGroupsWithDeps,
    projectParticipantTripGroups,
    selectParticipantTripGroupWithDeps,
    type MinimalOccupancySignup,
    type ParticipantGroupActionDeps,
    type ParticipantGroupsSignupContext,
    type ParticipantGroupsTripContext,
} from '../apps/frontend/src/server/internal/reis/reis-participant-groups';

interface TestSignupRecord extends ParticipantGroupsSignupContext {
    first_name: string;
    last_name: string;
    access_token: string | null;
    directus_relations: string | null;
}

function makeGroup(overrides: Partial<TripGroup> & Pick<TripGroup, 'id' | 'type' | 'name'>): TripGroup {
    return {
        trip_id: 1,
        capacity: 4,
        notes: null,
        is_locked: false,
        display_order: 0,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        ...overrides,
    };
}

function createParticipantTestHarness(initial: {
    trip: ParticipantGroupsTripContext;
    groups: TripGroup[];
    signups: TestSignupRecord[];
    sessionUserId?: string | null;
}) {
    const signups = new Map<number, TestSignupRecord>(
        initial.signups.map((s) => [s.id, { ...s }])
    );
    const groups = initial.groups.map((g) => ({ ...g }));

    const executor: GroupAssignmentExecutor = {
        getSignup: async (signupId): Promise<AssignableSignup | null> => {
            const row = signups.get(signupId);
            if (!row) return null;
            return {
                id: row.id,
                trip_id: row.trip_id,
                status: row.status,
                deposit_paid: row.deposit_paid,
                room_id: row.room_id,
                bus_id: row.bus_id,
            };
        },
        lockGroup: async (groupId): Promise<LockedTripGroup | null> => {
            const found = groups.find((g) => g.id === groupId);
            if (!found) return null;
            return {
                id: found.id,
                trip_id: found.trip_id,
                type: found.type,
                name: found.name,
                capacity: found.capacity,
                is_locked: found.is_locked,
            };
        },
        countOccupied: async (tripId, type, groupId, excludeSignupId) => {
            let count = 0;
            for (const s of signups.values()) {
                if (s.trip_id !== tripId) continue;
                if (s.id === excludeSignupId) continue;
                if (s.status === 'cancelled' || s.status === 'waitlist') continue;
                const assigned = type === 'room' ? s.room_id : s.bus_id;
                if (assigned === groupId) count++;
            }
            return count;
        },
        setSignupGroup: async (signupId, type, groupId) => {
            const existing = signups.get(signupId);
            if (!existing) return;
            if (type === 'room') existing.room_id = groupId;
            else existing.bus_id = groupId;
        },
    };

    const deps: ParticipantGroupActionDeps = {
        validateAccess: async (signupId, token) => {
            const signup = signups.get(signupId);
            if (!signup) return { authorized: false, error: 'Aanmelding niet gevonden.' };
            if (token && signup.access_token === token) {
                return { authorized: true, signup: { ...signup } };
            }
            if (initial.sessionUserId && signup.directus_relations === initial.sessionUserId) {
                return { authorized: true, signup: { ...signup } };
            }
            return { authorized: false, error: 'Geen toegang. Log in of gebruik de link uit de e-mail.' };
        },
        fetchTrip: async (tripId) => (tripId === initial.trip.id ? initial.trip : null),
        fetchGroups: async (tripId) => groups.filter((g) => g.trip_id === tripId),
        fetchOccupancySignups: async (tripId): Promise<MinimalOccupancySignup[]> =>
            Array.from(signups.values())
                .filter((s) => s.trip_id === tripId && s.status !== 'cancelled' && s.status !== 'waitlist')
                .map((s) => ({
                    id: s.id,
                    first_name: s.first_name,
                    last_name: s.last_name,
                    status: s.status,
                    room_id: s.room_id,
                    bus_id: s.bus_id,
                })),
        assignGroup: async (input) => assignSignupToGroupWithExecutor(executor, input),
        fetchFreshSignup: async (signupId) => {
            const row = signups.get(signupId);
            return row ? { ...row } : null;
        },
    };

    return { deps, signups };
}

describe('projectParticipantTripGroups', () => {
    const baseTrip: ParticipantGroupsTripContext = {
        id: 1,
        is_bus_trip: true,
        allow_group_selection: true,
        show_group_members: true,
    };

    const baseGroups: TripGroup[] = [
        makeGroup({ id: 10, type: 'room', name: 'Kamer 1', capacity: 4, notes: 'Stille kamer' }),
        makeGroup({ id: 11, type: 'room', name: 'Commissiekamer', capacity: 4, is_locked: true }),
        makeGroup({ id: 20, type: 'bus', name: 'Bus 1', capacity: 9 }),
    ];

    const baseSignups: MinimalOccupancySignup[] = [
        { id: 1, first_name: 'Anna', last_name: 'Jansen', status: 'confirmed', room_id: 10, bus_id: 20 },
        { id: 2, first_name: 'Bram', last_name: 'de Vries', status: 'confirmed', room_id: 10, bus_id: null },
        { id: 3, first_name: 'Geannuleerd', last_name: 'Persoon', status: 'cancelled', room_id: 10, bus_id: 20 },
        { id: 4, first_name: 'Wachtlijst', last_name: 'Persoon', status: 'waitlist', room_id: 10, bus_id: 20 },
    ];

    test('stuurt uitsluitend veilige DTO-velden zonder PII en telt cancelled/waitlist niet mee', () => {
        const result = projectParticipantTripGroups({
            trip: baseTrip,
            signup: { id: 1, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 10, bus_id: 20 },
            groups: baseGroups,
            signups: baseSignups,
        });

        expect(result.rooms).toHaveLength(1);
        expect(result.rooms[0]).toEqual({
            id: 10,
            type: 'room',
            name: 'Kamer 1',
            capacity: 4,
            occupiedCount: 2,
            notes: 'Stille kamer',
            isLocked: false,
            isCurrent: true,
            members: ['Anna Jansen', 'Bram de Vries'],
        });

        const allowedKeys = ['id', 'type', 'name', 'capacity', 'occupiedCount', 'notes', 'isLocked', 'isCurrent', 'members'].sort();
        for (const dto of [...result.rooms, ...result.buses]) {
            expect(Object.keys(dto).sort()).toEqual(allowedKeys);
        }
    });

    test('verbergt namen bij show_group_members = false maar behoudt live bezetting', () => {
        const result = projectParticipantTripGroups({
            trip: { ...baseTrip, show_group_members: false },
            signup: { id: 1, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 10, bus_id: 20 },
            groups: baseGroups,
            signups: baseSignups,
        });

        expect(result.showGroupMembers).toBe(false);
        expect(result.rooms[0]?.occupiedCount).toBe(2);
        expect(result.rooms[0]?.members).toEqual([]);
        expect(result.buses[0]?.occupiedCount).toBe(1);
        expect(result.buses[0]?.members).toEqual([]);
    });

    test('verbergt vergrendelde groepen waar deelnemer niet in zit en toont eigen vergrendelde groep als vastgezet', () => {
        const notInLocked = projectParticipantTripGroups({
            trip: baseTrip,
            signup: { id: 1, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 10, bus_id: null },
            groups: baseGroups,
            signups: baseSignups,
        });
        expect(notInLocked.rooms.map((r) => r.id)).toEqual([10]);
        expect(notInLocked.roomLockedByCommittee).toBe(false);

        const inLocked = projectParticipantTripGroups({
            trip: baseTrip,
            signup: { id: 9, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 11, bus_id: null },
            groups: baseGroups,
            signups: [
                ...baseSignups,
                { id: 9, first_name: 'Commissie', last_name: 'Lid', status: 'confirmed', room_id: 11, bus_id: null },
            ],
        });
        expect(inLocked.roomLockedByCommittee).toBe(true);
        expect(inLocked.currentRoom).toEqual({
            id: 11,
            name: 'Commissiekamer',
            notes: null,
            isLocked: true,
        });
        expect(inLocked.rooms.find((r) => r.id === 11)?.isLocked).toBe(true);
    });

    test('verbergt bussen volledig wanneer is_bus_trip = false', () => {
        const result = projectParticipantTripGroups({
            trip: { ...baseTrip, is_bus_trip: false },
            signup: { id: 1, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 10, bus_id: 20 },
            groups: baseGroups,
            signups: baseSignups,
        });

        expect(result.isBusTrip).toBe(false);
        expect(result.buses).toEqual([]);
        expect(result.currentBus).toBeNull();
        expect(result.currentBusId).toBeNull();
    });
});

describe('participant group server actions (with deps)', () => {
    test('gast met geldige access_token kan groepen ophalen en kamer kiezen, ongeldig token wordt geweigerd', async () => {
        const { deps, signups } = createParticipantTestHarness({
            trip: { id: 1, is_bus_trip: true, allow_group_selection: true, show_group_members: true },
            groups: [
                makeGroup({ id: 10, type: 'room', name: 'Kamer 1', capacity: 2 }),
                makeGroup({ id: 20, type: 'bus', name: 'Bus 1', capacity: 9 }),
            ],
            signups: [
                {
                    id: 100,
                    trip_id: 1,
                    first_name: 'Gast',
                    last_name: 'Deelnemer',
                    status: 'confirmed',
                    deposit_paid: true,
                    room_id: null,
                    bus_id: null,
                    access_token: 'secret-guest-token',
                    directus_relations: null,
                },
            ],
        });

        const denied = await getParticipantTripGroupsWithDeps(deps, 100, 'wrong-token');
        expect(denied.success).toBe(false);

        const fetched = await getParticipantTripGroupsWithDeps(deps, 100, 'secret-guest-token');
        expect(fetched.success).toBe(true);

        const selected = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 100,
            type: 'room',
            groupId: 10,
            token: 'secret-guest-token',
        });
        expect(selected.success).toBe(true);
        if (selected.success) {
            expect(selected.data.currentRoomId).toBe(10);
            expect(selected.data.rooms[0]?.occupiedCount).toBe(1);
        }
        expect(signups.get(100)?.room_id).toBe(10);

        const cleared = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 100,
            type: 'room',
            groupId: null,
            token: 'secret-guest-token',
        });
        expect(cleared.success).toBe(true);
        if (cleared.success) {
            expect(cleared.data.currentRoomId).toBeNull();
            expect(cleared.data.rooms[0]?.occupiedCount).toBe(0);
        }
    });

    test('weigert deposit_paid = false zowel bij ophalen als bij kiezen', async () => {
        const { deps } = createParticipantTestHarness({
            trip: { id: 1, is_bus_trip: false, allow_group_selection: true, show_group_members: true },
            groups: [makeGroup({ id: 10, type: 'room', name: 'Kamer 1', capacity: 4 })],
            signups: [
                {
                    id: 101,
                    trip_id: 1,
                    first_name: 'Onbetaald',
                    last_name: 'Lid',
                    status: 'confirmed',
                    deposit_paid: false,
                    room_id: null,
                    bus_id: null,
                    access_token: 'tok-unpaid',
                    directus_relations: 'user-1',
                },
            ],
            sessionUserId: 'user-1',
        });

        const fetched = await getParticipantTripGroupsWithDeps(deps, 101);
        expect(fetched.success).toBe(false);

        const selected = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 101,
            type: 'room',
            groupId: 10,
        });
        expect(selected.success).toBe(false);
        if (!selected.success) {
            expect(selected.code).toBe('DEPOSIT_REQUIRED');
        }
    });

    test('blokkeert zelf-verplaatsen wanneer huidige of doelgroep is_locked = true is', async () => {
        const { deps, signups } = createParticipantTestHarness({
            trip: { id: 1, is_bus_trip: false, allow_group_selection: true, show_group_members: true },
            groups: [
                makeGroup({ id: 10, type: 'room', name: 'Kamer 1', capacity: 4, is_locked: false }),
                makeGroup({ id: 11, type: 'room', name: 'Commissiekamer', capacity: 4, is_locked: true }),
            ],
            signups: [
                {
                    id: 102,
                    trip_id: 1,
                    first_name: 'Vastgezet',
                    last_name: 'Lid',
                    status: 'confirmed',
                    deposit_paid: true,
                    room_id: 11,
                    bus_id: null,
                    access_token: 'tok-locked',
                    directus_relations: null,
                },
            ],
        });

        const moveToOther = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 102,
            type: 'room',
            groupId: 10,
            token: 'tok-locked',
        });
        expect(moveToOther.success).toBe(false);
        if (!moveToOther.success) {
            expect(moveToOther.code).toBe('GROUP_LOCKED');
        }
        expect(signups.get(102)?.room_id).toBe(11);

        const clearOwn = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 102,
            type: 'room',
            groupId: null,
            token: 'tok-locked',
        });
        expect(clearOwn.success).toBe(false);
        if (!clearOwn.success) {
            expect(clearOwn.code).toBe('GROUP_LOCKED');
        }
        expect(signups.get(102)?.room_id).toBe(11);
    });

    test('geeft duidelijke Nederlandse foutmelding en live bezetting terug bij volle kamer', async () => {
        const { deps } = createParticipantTestHarness({
            trip: { id: 1, is_bus_trip: false, allow_group_selection: true, show_group_members: true },
            groups: [makeGroup({ id: 10, type: 'room', name: 'Kamer 1', capacity: 1 })],
            signups: [
                {
                    id: 103,
                    trip_id: 1,
                    first_name: 'Eerste',
                    last_name: 'Kandidaat',
                    status: 'confirmed',
                    deposit_paid: true,
                    room_id: 10,
                    bus_id: null,
                    access_token: null,
                    directus_relations: 'u-1',
                },
                {
                    id: 104,
                    trip_id: 1,
                    first_name: 'Tweede',
                    last_name: 'Kandidaat',
                    status: 'confirmed',
                    deposit_paid: true,
                    room_id: null,
                    bus_id: null,
                    access_token: 'tok-second',
                    directus_relations: null,
                },
            ],
        });

        const res = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 104,
            type: 'room',
            groupId: 10,
            token: 'tok-second',
        });

        expect(res.success).toBe(false);
        if (!res.success) {
            expect(res.code).toBe('GROUP_FULL');
            expect(res.error).toContain('Kamer is net volgeraakt');
            expect(res.data?.rooms[0]?.occupiedCount).toBe(1);
        }
    });

    test('blokkeert keuze wanneer allow_group_selection = false', async () => {
        const { deps } = createParticipantTestHarness({
            trip: { id: 1, is_bus_trip: false, allow_group_selection: false, show_group_members: true },
            groups: [makeGroup({ id: 10, type: 'room', name: 'Kamer 1', capacity: 4 })],
            signups: [
                {
                    id: 105,
                    trip_id: 1,
                    first_name: 'Laat',
                    last_name: 'Lid',
                    status: 'confirmed',
                    deposit_paid: true,
                    room_id: null,
                    bus_id: null,
                    access_token: 'tok-closed',
                    directus_relations: null,
                },
            ],
        });

        const res = await selectParticipantTripGroupWithDeps(deps, {
            signupId: 105,
            type: 'room',
            groupId: 10,
            token: 'tok-closed',
        });

        expect(res.success).toBe(false);
        if (!res.success) {
            expect(res.code).toBe('SELECTION_CLOSED');
        }
    });
});
