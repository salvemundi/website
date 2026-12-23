import { describe, expect, it, mock } from 'bun:test';
import type { TripSignup } from '@salvemundi/validations';

mock.module('server-only', () => ({}));
mock.module('@/server/utils/logger', () => ({
    safeConsoleError: mock(() => {}),
}));

const { buildReisSignupsCsv } = await import(
    '../apps/frontend/src/server/internal/reis/reis-export.utils'
);

const BASE_SIGNUP: TripSignup = {
    id: 101,
    trip_id: 7,
    first_name: 'Sanne',
    last_name: 'Jansen',
    email: 'sanne@salvemundi.nl',
    phone_number: '+31612345678',
    date_of_birth: '2001-04-12',
    id_document: 'passport',
    document_number: 'NL998877',
    document_expiry_date: '2030-01-01',
    allergies: 'Noten',
    special_notes: '',
    extra_luggage: false,
    willing_to_drive: false,
    role: 'participant',
    status: 'confirmed',
    deposit_paid: true,
    deposit_paid_at: '2026-05-01T10:00:00Z',
    full_payment_paid: false,
    full_payment_paid_at: null,
    deposit_email_sent: true,
    final_email_sent: false,
    room_id: 10,
    bus_id: null,
    directus_relations: null,
    access_token: null,
    created_at: '2026-04-20T09:00:00Z',
};

describe('buildReisSignupsCsv', () => {
    it('exports readable activity_name instead of numeric trip_activity_id', () => {
        const activitiesMap = new Map([
            [
                101,
                [
                    {
                        id: 1,
                        created_at: null,
                        trip_signup_id: 101,
                        trip_activity_id: 55,
                        activity_name: 'Kanoën op de Vltava',
                        selected_options: JSON.stringify({ Lunch: true }),
                    },
                    {
                        id: 2,
                        created_at: null,
                        trip_signup_id: 101,
                        trip_activity_id: 88,
                        activity_name: 'Brouwerijbezoek',
                        selected_options: null,
                    },
                ],
            ],
        ]);

        const { csv, rowCount } = buildReisSignupsCsv(
            [BASE_SIGNUP],
            activitiesMap,
            [
                {
                    id: 10,
                    trip_id: 7,
                    type: 'room',
                    name: 'Kamer 101',
                    capacity: 4,
                    notes: null,
                    is_locked: false,
                    display_order: 0,
                },
            ]
        );

        expect(rowCount).toBe(1);
        expect(csv).toContain('Kanoën op de Vltava (Lunch) | Brouwerijbezoek');
        expect(csv).toContain('Kamer 101');
        expect(csv).not.toContain('55 (Lunch)');
        expect(csv).not.toContain('| 88');
    });

    it('handles empty activities list cleanly without crash', () => {
        const { csv, rowCount } = buildReisSignupsCsv([BASE_SIGNUP], new Map(), []);
        expect(rowCount).toBe(1);
        expect(csv).toContain('Sanne');
        expect(csv).toContain('Bevestigd');
    });
});
