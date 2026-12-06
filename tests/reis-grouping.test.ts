import { describe, expect, test } from 'bun:test';
import {
    applyStatusGroupRelease,
    assignSignupToGroupWithExecutor,
    shouldReleaseGroupsForStatus,
    type AssignableSignup,
    type GroupAssignmentExecutor,
    type LockedTripGroup,
} from '../apps/frontend/src/server/internal/reis/reis-group-assignment';

function createFakeExecutor(initial: {
    signups: AssignableSignup[];
    groups: LockedTripGroup[];
}) {
    const signups = new Map<number, AssignableSignup>(
        initial.signups.map((s) => [s.id, { ...s }])
    );
    const groups = new Map<number, LockedTripGroup>(
        initial.groups.map((g) => [g.id, { ...g }])
    );
    const lockedGroupIds: number[] = [];

    const executor: GroupAssignmentExecutor = {
        getSignup: async (signupId) => {
            const row = signups.get(signupId);
            return row ? { ...row } : null;
        },
        lockGroup: async (groupId) => {
            lockedGroupIds.push(groupId);
            const row = groups.get(groupId);
            return row ? { ...row } : null;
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
            if (type === 'room') {
                existing.room_id = groupId;
            } else {
                existing.bus_id = groupId;
            }
        },
    };

    return { executor, signups, lockedGroupIds };
}

describe('assignSignupToGroupWithExecutor', () => {
    test('blokkeert deelnemer bij volle kamer, maar laat beheer toe met overCapacityWarning', async () => {
        const { executor, signups, lockedGroupIds } = createFakeExecutor({
            groups: [
                { id: 10, trip_id: 1, type: 'room', name: 'Kamer 1', capacity: 2, is_locked: false },
            ],
            signups: [
                { id: 1, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 10, bus_id: null },
                { id: 2, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 10, bus_id: null },
                { id: 3, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: null, bus_id: null },
            ],
        });

        const participantRes = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 3,
            type: 'room',
            groupId: 10,
            mode: 'participant',
        });

        expect(participantRes.success).toBe(false);
        if (!participantRes.success) {
            expect(participantRes.code).toBe('GROUP_FULL');
        }
        expect(signups.get(3)?.room_id).toBeNull();
        expect(lockedGroupIds).toContain(10);

        const beheerRes = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 3,
            type: 'room',
            groupId: 10,
            mode: 'beheer',
        });

        expect(beheerRes).toEqual({
            success: true,
            previousGroupId: null,
            newGroupId: 10,
            overCapacityWarning: true,
            occupiedAfter: 3,
            capacity: 2,
        });
        expect(signups.get(3)?.room_id).toBe(10);
    });

    test('blokkeert deelnemer bij vergrendelde groep (is_locked), maar laat beheer toe', async () => {
        const { executor, signups } = createFakeExecutor({
            groups: [
                { id: 20, trip_id: 1, type: 'room', name: 'Commissiekamer', capacity: 4, is_locked: true },
            ],
            signups: [
                { id: 5, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: null, bus_id: null },
            ],
        });

        const participantRes = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 5,
            type: 'room',
            groupId: 20,
            mode: 'participant',
        });
        expect(participantRes.success).toBe(false);
        if (!participantRes.success) {
            expect(participantRes.code).toBe('GROUP_LOCKED');
        }

        const beheerRes = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 5,
            type: 'room',
            groupId: 20,
            mode: 'beheer',
        });
        expect(beheerRes.success).toBe(true);
        if (beheerRes.success) {
            expect(beheerRes.overCapacityWarning).toBe(false);
        }
        expect(signups.get(5)?.room_id).toBe(20);
    });

    test('voorkomt cross-trip toewijzing en bus-in-room type-mismatch', async () => {
        const { executor } = createFakeExecutor({
            groups: [
                { id: 30, trip_id: 2, type: 'room', name: 'Andere reis kamer', capacity: 4, is_locked: false },
                { id: 31, trip_id: 1, type: 'bus', name: 'Bus 1', capacity: 9, is_locked: false },
            ],
            signups: [
                { id: 7, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: null, bus_id: null },
                { id: 8, trip_id: 2, status: 'confirmed', deposit_paid: true, room_id: null, bus_id: null },
            ],
        });

        const wrongTripGroup = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 7,
            type: 'room',
            groupId: 30,
            mode: 'beheer',
        });
        expect(wrongTripGroup.success).toBe(false);
        if (!wrongTripGroup.success) {
            expect(wrongTripGroup.code).toBe('GROUP_WRONG_TRIP');
        }

        const wrongTripSignup = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 8,
            type: 'room',
            groupId: 30,
            mode: 'beheer',
        });
        expect(wrongTripSignup.success).toBe(false);
        if (!wrongTripSignup.success) {
            expect(wrongTripSignup.code).toBe('SIGNUP_WRONG_TRIP');
        }

        const wrongType = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 7,
            type: 'room',
            groupId: 31,
            mode: 'beheer',
        });
        expect(wrongType.success).toBe(false);
        if (!wrongType.success) {
            expect(wrongType.code).toBe('GROUP_WRONG_TYPE');
        }
    });

    test('vereist deposit_paid en actieve status voor deelnemers', async () => {
        const { executor } = createFakeExecutor({
            groups: [
                { id: 40, trip_id: 1, type: 'room', name: 'Kamer A', capacity: 4, is_locked: false },
            ],
            signups: [
                { id: 11, trip_id: 1, status: 'confirmed', deposit_paid: false, room_id: null, bus_id: null },
                { id: 12, trip_id: 1, status: 'waitlist', deposit_paid: true, room_id: null, bus_id: null },
                { id: 13, trip_id: 1, status: 'cancelled', deposit_paid: true, room_id: null, bus_id: null },
            ],
        });

        const noDeposit = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 11,
            type: 'room',
            groupId: 40,
            mode: 'participant',
        });
        expect(noDeposit.success).toBe(false);
        if (!noDeposit.success) {
            expect(noDeposit.code).toBe('DEPOSIT_REQUIRED');
        }

        const waitlisted = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 12,
            type: 'room',
            groupId: 40,
            mode: 'participant',
        });
        expect(waitlisted.success).toBe(false);
        if (!waitlisted.success) {
            expect(waitlisted.code).toBe('SIGNUP_INELIGIBLE_STATUS');
        }

        const cancelled = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 13,
            type: 'room',
            groupId: 40,
            mode: 'participant',
        });
        expect(cancelled.success).toBe(false);
        if (!cancelled.success) {
            expect(cancelled.code).toBe('SIGNUP_INELIGIBLE_STATUS');
        }
    });

    test('ontkoppelt kamer/bus bij groupId === null', async () => {
        const { executor, signups } = createFakeExecutor({
            groups: [
                { id: 50, trip_id: 1, type: 'bus', name: 'Bus 2', capacity: 9, is_locked: false },
            ],
            signups: [
                { id: 15, trip_id: 1, status: 'confirmed', deposit_paid: true, room_id: 99, bus_id: 50 },
            ],
        });

        const res = await assignSignupToGroupWithExecutor(executor, {
            tripId: 1,
            signupId: 15,
            type: 'bus',
            groupId: null,
            mode: 'beheer',
        });

        expect(res).toEqual({
            success: true,
            previousGroupId: 50,
            newGroupId: null,
            overCapacityWarning: false,
            occupiedAfter: null,
            capacity: null,
        });
        expect(signups.get(15)?.bus_id).toBeNull();
        expect(signups.get(15)?.room_id).toBe(99);
    });
});

describe('applyStatusGroupRelease', () => {
    test('zet room_id en bus_id op null bij status cancelled of waitlist', () => {
        expect(shouldReleaseGroupsForStatus('cancelled')).toBe(true);
        expect(shouldReleaseGroupsForStatus('waitlist')).toBe(true);
        expect(shouldReleaseGroupsForStatus('confirmed')).toBe(false);
        expect(shouldReleaseGroupsForStatus('registered')).toBe(false);

        expect(applyStatusGroupRelease({ status: 'cancelled' as const })).toEqual({
            status: 'cancelled',
            room_id: null,
            bus_id: null,
        });

        expect(applyStatusGroupRelease({ status: 'waitlist' as const, room_id: 4, bus_id: 2 })).toEqual({
            status: 'waitlist',
            room_id: null,
            bus_id: null,
        });

        expect(applyStatusGroupRelease({ status: 'confirmed' as const })).toEqual({
            status: 'confirmed',
        });
    });
});
