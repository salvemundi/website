import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { type EnrichedPubCrawlSignup } from '@/server/internal/kroegentocht/kroegentocht-types';
import { buildMemberTickets, type EventTicketInput, type TripTicketRow } from './member-tickets.utils';

void describe('buildMemberTickets', () => {
    void it('expands paid pub_crawl signups into individual pub_crawl_tickets with qr_token and group_name', () => {
        const pubCrawlSignups: EnrichedPubCrawlSignup[] = [
            {
                id: 10,
                name: 'Lisa de Vries',
                email: 'lisa@salvemundi.nl',
                association: 'Salve Mundi',
                amount_tickets: 2,
                name_initials: '[]',
                payment_status: 'paid',
                group_name: 'Rood',
                is_member: true,
                created_at: '2026-11-01T12:00:00.000Z',
                updated_at: null,
                pub_crawl_event_id: {
                    id: 5,
                    name: 'Kroegentocht 2026',
                    date: '2026-11-15T20:00:00.000Z',
                },
                tickets: [
                    {
                        id: 101,
                        signup_id: 10,
                        qr_token: 'pc-token-1',
                        checked_in: false,
                        created_at: null,
                        updated_at: null,
                        name: 'Lisa',
                        initial: 'V',
                    },
                    {
                        id: 102,
                        signup_id: 10,
                        qr_token: 'pc-token-2',
                        checked_in: false,
                        created_at: null,
                        updated_at: null,
                        name: 'Bram',
                        initial: 'K',
                    },
                ],
            },
        ];

        const tickets = buildMemberTickets([], pubCrawlSignups, []);

        assert.equal(tickets.length, 2);
        assert.equal(tickets[0].id, 101);
        assert.equal(tickets[0].type, 'pub_crawl');
        assert.equal(tickets[0].qr_token, 'pc-token-1');
        assert.equal(tickets[0].group_name, 'Rood');
        assert.equal(tickets[0].participant_name, 'Lisa V.');
        assert.equal(tickets[0].event_id.name, 'Kroegentocht 2026');
        assert.equal(tickets[0].event_id.location, 'Groep Rood');

        assert.equal(tickets[1].id, 102);
        assert.equal(tickets[1].type, 'pub_crawl');
        assert.equal(tickets[1].qr_token, 'pc-token-2');
        assert.equal(tickets[1].group_name, 'Rood');
        assert.equal(tickets[1].participant_name, 'Bram K.');
    });

    void it('excludes unpaid pub_crawl and event signups completely so no qr_token leaks', () => {
        const pubCrawlSignups: EnrichedPubCrawlSignup[] = [
            {
                id: 11,
                name: 'Open Deelnemer',
                email: 'open@salvemundi.nl',
                association: 'Salve Mundi',
                amount_tickets: 1,
                name_initials: '[]',
                payment_status: 'open',
                group_name: null,
                is_member: true,
                created_at: '2026-11-02T12:00:00.000Z',
                updated_at: null,
                pub_crawl_event_id: {
                    id: 5,
                    name: 'Kroegentocht 2026',
                },
                tickets: [
                    {
                        id: 103,
                        signup_id: 11,
                        qr_token: 'should-not-leak',
                        checked_in: false,
                        created_at: null,
                        updated_at: null,
                        name: 'Open',
                        initial: 'D',
                    },
                ],
            },
        ];

        const unpaidEvents: EventTicketInput[] = ['open', 'failed', 'canceled', 'expired'].map((status, idx) => ({
            id: 200 + idx,
            event_id: 3,
            participant_name: 'Onbetaald Lid',
            participant_email: 'open@salvemundi.nl',
            payment_status: status as EventTicketInput['payment_status'],
            qr_token: `r-3-leak-${status}`,
            created_at: '2026-11-10T10:00:00.000Z',
            checked_in: false,
            checked_in_at: null,
            directus_relations: null,
            is_member: true,
            participant_phone: null,
            submission_file_url: null,
            event: { id: 3, name: 'Cantus', event_date: '2026-11-20', location: 'Strijp-S' },
        }));

        const tickets = buildMemberTickets(unpaidEvents, pubCrawlSignups, []);
        assert.equal(tickets.length, 0);
    });

    void it('never leaks trip_signups.access_token as qr_token and keeps event qr_token intact', () => {
        const eventSignups: EventTicketInput[] = [
            {
                id: 20,
                event_id: 3,
                participant_name: 'Lisa de Vries',
                participant_email: 'lisa@salvemundi.nl',
                payment_status: 'paid',
                qr_token: 'r-3-event-token',
                created_at: '2026-11-10T10:00:00.000Z',
                checked_in: false,
                checked_in_at: null,
                directus_relations: null,
                is_member: true,
                participant_phone: null,
                submission_file_url: null,
                event: {
                    id: 3,
                    name: 'Cantus',
                    event_date: '2026-11-20',
                    location: 'Strijp-S',
                },
            },
        ];

        const tripSignups: TripTicketRow[] = [
            {
                id: 30,
                status: 'confirmed',
                created_at: '2026-11-12T10:00:00.000Z',
                first_name: 'Lisa',
                last_name: 'de Vries',
                trip_id: 9,
                trip_name: 'Wintersport 2027',
                trip_event_date: '2027-01-15',
            },
        ];

        const tickets = buildMemberTickets(eventSignups, [], tripSignups);
        assert.equal(tickets.length, 2);

        const tripTicket = tickets.find(t => t.type === 'trip');
        const eventTicket = tickets.find(t => t.type === 'event');

        assert.ok(tripTicket);
        assert.equal(tripTicket.qr_token, null);
        assert.equal('access_token' in tripTicket, false);
        assert.equal(eventTicket?.qr_token, 'r-3-event-token');
        assert.equal(tickets[0].type, 'trip');
    });
});
