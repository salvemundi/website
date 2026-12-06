import { describe, expect, test } from 'bun:test';
import {
    filterTripGroupingMailRecipients,
    summarizeTripGroupingMailAudience,
} from '../packages/validations/src/schema/beheer-trip.zod';
import {
    buildTripGroupingMailPayloads,
    renderTripGroupingTemplate,
    type GroupingMailGroupRecord,
    type GroupingMailSignupRecord,
    type GroupingMailTripRecord,
} from '../apps/services/mail-service/src/services/trip-grouping-mail.utils';
import { resolveRegistrationStatusUpdate } from '../apps/services/finance-service/src/services/registration-status.utils';

const baseSignups: GroupingMailSignupRecord[] = [
    {
        id: 1,
        first_name: 'Anna',
        last_name: 'Jansen',
        email: 'anna@example.com',
        status: 'confirmed',
        deposit_paid: true,
        directus_relations: 'user-1',
        access_token: 'tok-anna',
        room_id: 10,
        bus_id: 20,
    },
    {
        id: 2,
        first_name: 'Gast',
        last_name: 'Een',
        email: 'gast1@example.com',
        status: 'confirmed',
        deposit_paid: true,
        directus_relations: null,
        access_token: 'tok-gast-1',
        room_id: 10,
        bus_id: null,
    },
    {
        id: 3,
        first_name: 'Gast',
        last_name: 'Oningedeeld',
        email: 'gast2@example.com',
        status: 'confirmed',
        deposit_paid: true,
        directus_relations: null,
        access_token: 'tok-gast-2',
        room_id: null,
        bus_id: null,
    },
    {
        id: 4,
        first_name: 'Geannuleerd',
        last_name: 'Persoon',
        email: 'cancelled@example.com',
        status: 'cancelled',
        deposit_paid: true,
        directus_relations: null,
        access_token: 'tok-cancel',
        room_id: 10,
        bus_id: 20,
    },
    {
        id: 5,
        first_name: 'Wachtlijst',
        last_name: 'Persoon',
        email: 'waitlist@example.com',
        status: 'waitlist',
        deposit_paid: true,
        directus_relations: null,
        access_token: 'tok-wait',
        room_id: 10,
        bus_id: 20,
    },
    {
        id: 6,
        first_name: 'NietBetaald',
        last_name: 'Lid',
        email: 'unpaid@example.com',
        status: 'confirmed',
        deposit_paid: false,
        directus_relations: 'user-6',
        access_token: 'tok-unpaid',
        room_id: 10,
        bus_id: 20,
    },
];

const baseGroups: GroupingMailGroupRecord[] = [
    { id: 10, type: 'room', name: 'Kamer 101', notes: 'Stille kamer' },
    { id: 20, type: 'bus', name: 'Bus 1', notes: 'Vertrek 07:00' },
];

const baseTrip: GroupingMailTripRecord = {
    id: 42,
    name: 'Berlijn 2026',
    is_bus_trip: true,
    allow_group_selection: true,
    show_group_members: true,
};

describe('filterTripGroupingMailRecipients & summarizeTripGroupingMailAudience', () => {
    test('filtert alleen gasten, alle ingedeelden en alle aanbetaalden en sluit cancelled/waitlist/onbetaald uit', () => {
        const guests = filterTripGroupingMailRecipients(baseSignups, 'guests_only', true);
        expect(guests.map((s) => s.id)).toEqual([2, 3]);

        const assigned = filterTripGroupingMailRecipients(baseSignups, 'assigned_only', true);
        expect(assigned.map((s) => s.id)).toEqual([1, 2]);

        const allDepositPaid = filterTripGroupingMailRecipients(baseSignups, 'all_deposit_paid', true);
        expect(allDepositPaid.map((s) => s.id)).toEqual([1, 2, 3]);

        expect(summarizeTripGroupingMailAudience(baseSignups, 'all_deposit_paid', true)).toEqual({
            totalRecipients: 3,
            withoutRoomCount: 1,
            withoutBusCount: 2,
        });

        expect(summarizeTripGroupingMailAudience(baseSignups, 'guests_only', false)).toEqual({
            totalRecipients: 2,
            withoutRoomCount: 1,
            withoutBusCount: 0,
        });
    });
});

describe('buildTripGroupingMailPayloads & trip_grouping.hbs', () => {
    test('bouwt persoonlijke payload met kamer/busgenoten en access_token-link zonder cancelled/waitlist', () => {
        const payloads = buildTripGroupingMailPayloads({
            trip: baseTrip,
            groups: baseGroups,
            allSignups: baseSignups,
            audience: 'all_deposit_paid',
            publicUrl: 'https://salvemundi.nl/',
        });

        expect(payloads).toHaveLength(3);

        const anna = payloads.find((p) => p.signupId === 1);
        expect(anna?.data).toEqual({
            subject: 'Jouw indeling voor Berlijn 2026',
            firstName: 'Anna',
            tripName: 'Berlijn 2026',
            isBusTrip: true,
            showGroupMembers: true,
            allowGroupSelection: true,
            room: {
                name: 'Kamer 101',
                notes: 'Stille kamer',
                members: ['Anna Jansen', 'Gast Een', 'NietBetaald Lid'],
            },
            bus: {
                name: 'Bus 1',
                notes: 'Vertrek 07:00',
                members: ['Anna Jansen', 'NietBetaald Lid'],
            },
            manageUrl: 'https://salvemundi.nl/reis/betalen/restbetaling?id=1&t=tok-anna',
        });

        const unassignedGuest = payloads.find((p) => p.signupId === 3);
        expect(unassignedGuest?.data.room).toBeNull();
        expect(unassignedGuest?.data.bus).toBeNull();
        expect(unassignedGuest?.data.manageUrl).toBe(
            'https://salvemundi.nl/reis/betalen/restbetaling?id=3&t=tok-gast-2'
        );
    });

    test('verbergt namen bij show_group_members = false en bus bij is_bus_trip = false', () => {
        const payloads = buildTripGroupingMailPayloads({
            trip: { ...baseTrip, is_bus_trip: false, show_group_members: false },
            groups: baseGroups,
            allSignups: baseSignups,
            audience: 'assigned_only',
            publicUrl: 'https://salvemundi.nl',
        });

        const anna = payloads.find((p) => p.signupId === 1);
        expect(anna?.data.isBusTrip).toBe(false);
        expect(anna?.data.bus).toBeNull();
        expect(anna?.data.showGroupMembers).toBe(false);
        expect(anna?.data.room?.members).toEqual([]);
    });

    test('rendert trip_grouping.hbs foutloos voor ingedeelde en oningedeelde ontvangers', () => {
        const payloads = buildTripGroupingMailPayloads({
            trip: baseTrip,
            groups: baseGroups,
            allSignups: baseSignups,
            audience: 'all_deposit_paid',
            publicUrl: 'https://salvemundi.nl',
        });

        const assignedHtml = renderTripGroupingTemplate(payloads[0].data);
        expect(assignedHtml).toContain('Kamer 101');
        expect(assignedHtml).toContain('Stille kamer');
        expect(assignedHtml).toContain('Bus 1');
        expect(assignedHtml).toContain('Anna Jansen');

        const unassignedHtml = renderTripGroupingTemplate(payloads[2].data);
        expect(unassignedHtml).toContain('nog niet ingedeeld in een kamer');
        expect(unassignedHtml).toContain('nog niet ingedeeld in een bus');
        expect(unassignedHtml).toContain('tok-gast-2');
    });
});

describe('resolveRegistrationStatusUpdate voor trip_signup (zonder Directus)', () => {
    test('skippt failed/canceled/expired voor trip_signup foutloos zonder niet-bestaande payment_status update', () => {
        for (const status of ['failed', 'canceled', 'expired']) {
            const res = resolveRegistrationStatusUpdate({
                registrationType: 'trip_signup',
                targetStatus: status,
            });
            expect(res.action).toBe('skip');
            expect(res.shouldQueueDirectusRetry).toBe(false);
            expect(res.updateData).toBeUndefined();
        }
    });

    test('update deposit_paid/full_payment_paid in Postgres zonder DirectusRetryService voor trip_signup', () => {
        const nowIso = '2026-12-06T12:00:00.000Z';

        const depositRes = resolveRegistrationStatusUpdate({
            registrationType: 'trip_signup',
            targetStatus: 'paid',
            paymentType: 'deposit',
            nowIso,
        });
        expect(depositRes).toEqual({
            action: 'update',
            updateData: {
                deposit_paid: true,
                deposit_paid_at: nowIso,
                updated_at: nowIso,
            },
            shouldQueueDirectusRetry: false,
        });

        const finalRes = resolveRegistrationStatusUpdate({
            registrationType: 'trip_signup',
            targetStatus: 'paid',
            paymentType: 'final',
            nowIso,
        });
        expect(finalRes).toEqual({
            action: 'update',
            updateData: {
                full_payment_paid: true,
                full_payment_paid_at: nowIso,
                updated_at: nowIso,
            },
            shouldQueueDirectusRetry: false,
        });
    });
});
