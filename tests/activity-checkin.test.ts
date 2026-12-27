import { describe, expect, it } from 'bun:test';
import { toggleCheckInSchema } from '../packages/validations/src/schema/activity.zod';
import {
    generateActivityQrToken,
    performScanEventTicket,
    performToggleCheckIn,
    type ScanEventTicketAuditPayload,
    type ScanEventTicketDeps,
    type ScanEventTicketRow,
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
            payment_status: 'paid',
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
                payment_status: 'paid',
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
                payment_status: 'paid',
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

describe('generateActivityQrToken', () => {
    it('generates r-<eventId>-<UUIDv4> tokens for manual and public signups', () => {
        const token = generateActivityQrToken(42);
        expect(token).toMatch(/^r-42-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    });
});

describe('performScanEventTicket', () => {
    const sampleRow: ScanEventTicketRow = {
        id: 201,
        event_id: 42,
        participant_name: 'Sofie Bakker',
        participant_email: 'sofie@salvemundi.nl',
        payment_status: 'paid',
        checked_in: false,
        checked_in_at: null,
        qr_token: 'r-42-11111111-2222-4333-8444-555555555555',
    };

    function createScanDeps(overrides: Partial<ScanEventTicketDeps> = {}) {
        const calls = {
            tokens: [] as string[],
            revalidated: [] as number[],
            audits: [] as ScanEventTicketAuditPayload[],
        };
        const deps: ScanEventTicketDeps = {
            verifyBola: async () => { },
            scanInTransaction: async (_eventId, trimmedToken) => {
                calls.tokens.push(trimmedToken);
                return { outcome: 'checked_in', row: sampleRow };
            },
            revalidate: (eventId) => { calls.revalidated.push(eventId); },
            setAudit: (data) => { calls.audits.push(data); },
            now: () => new Date('2026-12-06T19:00:00.000Z'),
            ...overrides,
        };
        return { deps, calls };
    }

    it('trims scanned token, checks in paid signup, records audit, and revalidates', async () => {
        const { deps, calls } = createScanDeps();
        const res = await performScanEventTicket(
            { eventId: 42, token: `  ${sampleRow.qr_token} \n` },
            deps
        );

        expect(calls.tokens).toEqual([sampleRow.qr_token!]);
        expect(res).toEqual({
            success: true,
            status: 'checked_in',
            message: 'Sofie Bakker succesvol ingecheckt!',
            signup: {
                id: 201,
                participant_name: 'Sofie Bakker',
                participant_email: 'sofie@salvemundi.nl',
                checked_in: true,
                checked_in_at: '2026-12-06T19:00:00.000Z',
                qr_token: sampleRow.qr_token,
            },
        });
        expect(calls.revalidated).toEqual([42]);
        expect(calls.audits[0]?.metadata).toEqual({ event_id: 42, already_checked_in: false });
    });

    it('rejects empty/whitespace tokens before touching DB', async () => {
        const { deps, calls } = createScanDeps();
        const res = await performScanEventTicket({ eventId: 42, token: '   ' }, deps);

        expect(res).toEqual({ success: false, status: 'invalid', error: 'Ongeldige QR-code.' });
        expect(calls.tokens).toHaveLength(0);
    });

    it('blocks unpaid signups without revalidating', async () => {
        const { deps, calls } = createScanDeps({
            scanInTransaction: async () => ({
                outcome: 'unpaid',
                row: { ...sampleRow, payment_status: 'open' },
            }),
        });

        const res = await performScanEventTicket({ eventId: 42, token: sampleRow.qr_token! }, deps);

        expect(res.success).toBe(false);
        if (!res.success) {
            expect(res.status).toBe('unpaid');
            expect(res.error).toContain('nog niet betaald');
        }
        expect(calls.revalidated).toHaveLength(0);
    });

    it('returns idempotent already_checked_in without unchecking on duplicate scan', async () => {
        const { deps, calls } = createScanDeps({
            scanInTransaction: async () => ({
                outcome: 'already_checked_in',
                row: { ...sampleRow, checked_in: true, checked_in_at: '2026-12-06T18:30:00.000Z' },
            }),
        });

        const res = await performScanEventTicket({ eventId: 42, token: sampleRow.qr_token! }, deps);

        expect(res.success).toBe(true);
        if (res.success) {
            expect(res.status).toBe('already_checked_in');
            expect(res.message).toContain('al ingecheckt');
            expect(res.signup.checked_in).toBe(true);
            expect(res.signup.checked_in_at).toBe('2026-12-06T18:30:00.000Z');
        }
        expect(calls.revalidated).toHaveLength(0);
        expect(calls.audits[0]?.metadata).toEqual({ event_id: 42, already_checked_in: true });
    });

    it('rejects unknown or cross-event tokens cleanly', async () => {
        const { deps } = createScanDeps({
            scanInTransaction: async () => ({ outcome: 'not_found' }),
        });

        const res = await performScanEventTicket({ eventId: 42, token: 'r-99-other-event' }, deps);

        expect(res).toEqual({
            success: false,
            status: 'not_found',
            error: 'QR-code hoort niet bij deze activiteit.',
        });
    });
});
