import { describe, expect, it } from 'bun:test';
import { toggleCheckInSchema } from '../packages/validations/src/schema/activity.zod';
import {
    performToggleCheckIn,
    type ToggleCheckInAuditPayload,
    type ToggleCheckInDeps,
} from '../apps/frontend/src/server/internal/activiteiten/activiteiten-checkin';

function createDeps(overrides: Partial<ToggleCheckInDeps> = {}) {
    const calls = {
        bolaEventIds: [] as number[],
        updates: [] as Array<{ signupId: number; eventId: number; payload: { checked_in: boolean; checked_in_at: string | null } }>,
        revalidatedEventIds: [] as number[],
        audits: [] as ToggleCheckInAuditPayload[],
    };

    const deps: ToggleCheckInDeps = {
        verifyBola: async (eventId) => {
            calls.bolaEventIds.push(eventId);
        },
        findSignupById: async (signupId) => ({
            id: signupId,
            event_id: 42,
            participant_name: 'Jan Jansen',
            checked_in: false,
        }),
        updateSignupCheckIn: async (signupId, eventId, payload) => {
            calls.updates.push({ signupId, eventId, payload });
            return true;
        },
        revalidate: (eventId) => {
            calls.revalidatedEventIds.push(eventId);
        },
        setAudit: (data) => {
            calls.audits.push(data);
        },
        now: () => new Date('2026-12-06T12:00:00.000Z'),
        ...overrides,
    };

    return { deps, calls };
}

describe('performToggleCheckIn', () => {
    it('performs a single event-scoped update, records audit metadata, and revalidates on check-in', async () => {
        const { deps, calls } = createDeps();

        const result = await performToggleCheckIn({ signupId: 101, eventId: 42, checkedIn: true }, deps);

        expect(result).toEqual({
            success: true,
            checkedIn: true,
            checkedInAt: '2026-12-06T12:00:00.000Z',
        });
        expect(calls.bolaEventIds).toEqual([42]);
        expect(calls.updates).toEqual([
            {
                signupId: 101,
                eventId: 42,
                payload: {
                    checked_in: true,
                    checked_in_at: '2026-12-06T12:00:00.000Z',
                },
            },
        ]);
        expect(calls.revalidatedEventIds).toEqual([42]);
        expect(calls.audits).toEqual([
            {
                resource: { type: 'event_signup', id: '101', label: 'Jan Jansen' },
                before: { checked_in: false },
                after: { checked_in: true },
                metadata: { event_id: 42 },
            },
        ]);
    });

    it('clears checked_in_at and logs accurate before/after state on check-out', async () => {
        const { deps, calls } = createDeps({
            findSignupById: async (signupId) => ({
                id: signupId,
                event_id: 42,
                participant_name: 'Jan Jansen',
                checked_in: true,
            }),
        });

        const result = await performToggleCheckIn({ signupId: 101, eventId: 42, checkedIn: false }, deps);

        expect(result).toEqual({
            success: true,
            checkedIn: false,
            checkedInAt: null,
        });
        expect(calls.updates).toHaveLength(1);
        expect(calls.updates[0]?.payload).toEqual({
            checked_in: false,
            checked_in_at: null,
        });
        expect(calls.audits[0]?.before).toEqual({ checked_in: true });
        expect(calls.audits[0]?.after).toEqual({ checked_in: false });
    });

    it('returns the BOLA error message without updating or revalidating when unauthorized', async () => {
        const { deps, calls } = createDeps({
            verifyBola: async () => {
                throw new Error('Helaas, je mag alleen activiteiten van je eigen commissie beheren.');
            },
        });

        const result = await performToggleCheckIn({ signupId: 101, eventId: 42, checkedIn: true }, deps);

        expect(result).toEqual({
            success: false,
            error: 'Helaas, je mag alleen activiteiten van je eigen commissie beheren.',
        });
        expect(calls.updates).toHaveLength(0);
        expect(calls.revalidatedEventIds).toHaveLength(0);
    });

    it('rejects signups belonging to a different event without mutating the database', async () => {
        const { deps, calls } = createDeps({
            findSignupById: async (signupId) => ({
                id: signupId,
                event_id: 999,
                participant_name: 'Andere Activiteit',
                checked_in: false,
            }),
        });

        const result = await performToggleCheckIn({ signupId: 101, eventId: 42, checkedIn: true }, deps);

        expect(result).toEqual({
            success: false,
            error: 'Aanmelding niet gevonden voor deze activiteit.',
        });
        expect(calls.updates).toHaveLength(0);
        expect(calls.revalidatedEventIds).toHaveLength(0);
    });

    it('returns an explicit error when the signup does not exist', async () => {
        const { deps, calls } = createDeps({
            findSignupById: async () => null,
        });

        const result = await performToggleCheckIn({ signupId: 404, eventId: 42, checkedIn: true }, deps);

        expect(result).toEqual({
            success: false,
            error: 'Aanmelding niet gevonden voor deze activiteit.',
        });
        expect(calls.updates).toHaveLength(0);
        expect(calls.revalidatedEventIds).toHaveLength(0);
    });

    it('returns an explicit failure and skips revalidation when the DB update affects 0 rows', async () => {
        const { deps, calls } = createDeps({
            updateSignupCheckIn: async () => false,
        });

        const result = await performToggleCheckIn({ signupId: 101, eventId: 42, checkedIn: true }, deps);

        expect(result).toEqual({
            success: false,
            error: 'Check-in status kon niet worden bijgewerkt.',
        });
        expect(calls.revalidatedEventIds).toHaveLength(0);
    });
});

describe('toggleCheckInSchema', () => {
    it('accepts valid check-in payloads and rejects NaN eventId', () => {
        expect(toggleCheckInSchema.safeParse({ signupId: 10, eventId: 42, checkedIn: true }).success).toBe(true);
        expect(toggleCheckInSchema.safeParse({ signupId: 10, eventId: Number('not-a-number'), checkedIn: true }).success).toBe(false);
    });
});
