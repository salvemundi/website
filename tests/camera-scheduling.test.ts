import { describe, expect, test } from 'bun:test';
import {
    saveCameraRequestSchema,
    scheduleCameraRequestSchema,
} from '../packages/validations/src/schema/camera.zod';
import { periodsOverlap } from '../apps/frontend/src/shared/lib/camera-period';
import { parseNlDate } from '../apps/frontend/src/components/islands/camera/camera-utils';

const PHOTOGRAPHER_UUID = '11111111-2222-4333-8444-555555555555';
const REQUESTER_UUID = '22222222-3333-4444-8555-666666666666';
const REQUEST_UUID = '33333333-4444-4555-8666-777777777777';

describe('scheduleCameraRequestSchema validatie', () => {
    test('accepteert gekoppelde activiteit met directe goedkeuring en fotograaf', () => {
        const parsed = scheduleCameraRequestSchema.safeParse({
            event_id: 42,
            event_name: 'Sintercantus',
            start_date: '2026-12-10',
            start_time: '20:00',
            end_date: '2026-12-11',
            end_time: '02:00',
            assigned_photographer_user_id: PHOTOGRAPHER_UUID,
            note_admin: '  Camera ophalen om 19:30  ',
            status: 'approved',
        });

        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.event_id).toBe(42);
        expect(parsed.data.assigned_photographer_user_id).toBe(PHOTOGRAPHER_UUID);
        expect(parsed.data.note_admin).toBe('Camera ophalen om 19:30');
        expect(parsed.data.status).toBe('approved');
    });

    test('accepteert los moment zonder event_id, fotograaf en tijden (default status approved)', () => {
        const parsed = scheduleCameraRequestSchema.safeParse({
            event_id: null,
            event_name: "Bestuursfoto's",
            start_date: '2027-01-15',
            start_time: '',
            end_date: '2027-01-15',
            end_time: '',
            assigned_photographer_user_id: '',
            note_admin: '',
        });

        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.event_id).toBeNull();
        expect(parsed.data.start_time).toBeNull();
        expect(parsed.data.end_time).toBeNull();
        expect(parsed.data.assigned_photographer_user_id).toBeNull();
        expect(parsed.data.note_admin).toBeNull();
        expect(parsed.data.status).toBe('approved');
    });

    test('accepteert status requested', () => {
        const parsed = scheduleCameraRequestSchema.safeParse({
            event_name: 'Borrel',
            start_date: '2027-02-01',
            end_date: '2027-02-01',
            status: 'requested',
        });

        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.status).toBe('requested');
    });

    test('weigert ongeldige status, einddatum voor startdatum en eindtijd voor starttijd', () => {
        const badStatus = scheduleCameraRequestSchema.safeParse({
            event_name: 'Test',
            start_date: '2027-02-01',
            end_date: '2027-02-01',
            status: 'rejected',
        });
        expect(badStatus.success).toBe(false);

        const badDates = scheduleCameraRequestSchema.safeParse({
            event_name: 'Test',
            start_date: '2027-02-05',
            end_date: '2027-02-04',
            status: 'approved',
        });
        expect(badDates.success).toBe(false);

        const badTimes = scheduleCameraRequestSchema.safeParse({
            event_name: 'Test',
            start_date: '2027-02-05',
            start_time: '18:00',
            end_date: '2027-02-05',
            end_time: '17:30',
            status: 'approved',
        });
        expect(badTimes.success).toBe(false);
    });

    test('accepteert optionele requester_id bij inplannen namens een ander lid', () => {
        const parsed = scheduleCameraRequestSchema.safeParse({
            event_name: 'Kroegentocht',
            start_date: '2027-03-10',
            end_date: '2027-03-10',
            requester_id: REQUESTER_UUID,
            status: 'approved',
        });

        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.requester_id).toBe(REQUESTER_UUID);
    });
});

describe('saveCameraRequestSchema volledig bewerken', () => {
    test('accepteert volledig bijwerken van activiteit, periode, aanvrager, fotograaf en foto-status', () => {
        const parsed = saveCameraRequestSchema.safeParse({
            id: REQUEST_UUID,
            event_id: 99,
            event_name: 'Wintersport Reis',
            start_date: '2027-01-10',
            start_time: '08:00',
            end_date: '2027-01-17',
            end_time: '20:00',
            requester_id: REQUESTER_UUID,
            assigned_photographer_user_id: PHOTOGRAPHER_UUID,
            status: 'approved',
            photo_status: 'editing',
            note_admin: 'Extra accu meegeven',
        });

        expect(parsed.success).toBe(true);
        if (!parsed.success) return;
        expect(parsed.data.event_id).toBe(99);
        expect(parsed.data.event_name).toBe('Wintersport Reis');
        expect(parsed.data.requester_id).toBe(REQUESTER_UUID);
        expect(parsed.data.photo_status).toBe('editing');
    });

    test('weigert ongeldige periode bij bewerken van bestaande aanvraag', () => {
        const parsed = saveCameraRequestSchema.safeParse({
            id: REQUEST_UUID,
            status: 'approved',
            photo_status: 'not_started',
            assigned_photographer_user_id: null,
            note_admin: null,
            start_date: '2027-01-20',
            end_date: '2027-01-19',
        });

        expect(parsed.success).toBe(false);
    });
});

describe('camera-period & datum-parser helpers', () => {
    test('parseNlDate ondersteunt dd-mm-jjjj en ISO-datums', () => {
        expect(parseNlDate('6-12-2026')).toBe('2026-12-06');
        expect(parseNlDate('2026-12-06')).toBe('2026-12-06');
        expect(parseNlDate('ongeldig')).toBeNull();
    });

    test('periodsOverlap detecteert overlappende en aaneensluitende periodes correct', () => {
        expect(
            periodsOverlap(
                { start_date: '2026-12-10', start_time: '18:00', end_date: '2026-12-10', end_time: '21:00' },
                { start_date: '2026-12-10', start_time: '20:00', end_date: '2026-12-10', end_time: '23:00' },
            ),
        ).toBe(true);
        expect(
            periodsOverlap(
                { start_date: '2026-12-10', start_time: '14:00', end_date: '2026-12-10', end_time: '16:00' },
                { start_date: '2026-12-10', start_time: '16:00', end_date: '2026-12-10', end_time: '18:00' },
            ),
        ).toBe(false);
    });
});
