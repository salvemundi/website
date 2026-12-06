import { describe, expect, it } from 'bun:test';
import {
    buildActivityReminderPayload,
    buildPubCrawlReminderPayload,
    getAmsterdamDateString,
    runEventReminderCheck,
    type EventReminderDeps,
    type ReminderEventRow,
    type ReminderEventSignupRow,
    type ReminderMailRequest,
    type ReminderPubCrawlEventRow,
    type ReminderPubCrawlSignupRow,
    type ReminderPubCrawlTicketRow,
} from '../src/services/event-reminder.utils.js';

const sampleEvent: ReminderEventRow = {
    id: 7,
    name: 'Cantus',
    event_date: '2026-12-06',
    description: null,
    description_logged_in: null,
    price_members: '10.00',
    price_non_members: '15.00',
    max_sign_ups: 100,
    only_members: false,
    one_sign_up_max: true,
    committee_id: 1,
    created_at: '2026-11-01T10:00:00.000Z',
    updated_at: null,
    image: null,
    contact: 'feest@salvemundi.nl',
    event_time: '20:00:00',
    location: 'Strijp-S',
    event_time_end: null,
    event_date_end: null,
    custom_url: null,
    registration_deadline: null,
    status: 'published',
    publish_date: null,
    is_visible: true,
    require_submission: false,
    submission_label: null,
    submission_description: null,
    signup_count: 10,
} as unknown as ReminderEventRow;

const memberSignup: ReminderEventSignupRow = {
    id: 50,
    event_id: 7,
    participant_name: 'Sanne Lid',
    participant_email: 'sanne@salvemundi.nl',
    participant_phone: null,
    payment_status: 'paid',
    qr_token: 'r-7-member-token',
    directus_relations: 'user-uuid-1',
    is_member: true,
    checked_in: false,
    checked_in_at: null,
    created_at: '2026-11-10T10:00:00.000Z',
    submission_file_url: null,
};

const guestSignup: ReminderEventSignupRow = {
    ...memberSignup,
    id: 51,
    participant_name: 'Bram Gast',
    participant_email: 'bram@example.com',
    qr_token: 'r-7-guest-token',
    directus_relations: null,
    is_member: false,
};

const samplePubCrawl: ReminderPubCrawlEventRow = {
    id: 12,
    name: 'Kroegentocht 2026',
    email: 'kroegentocht@salvemundi.nl',
    created_at: '2026-10-01T10:00:00.000Z',
    updated_at: null,
    image: null,
    date: '2026-12-06 20:30:00',
    description: null,
    whatsapp_community_url: null,
    google_sheet_id: null,
    groups: ['Rood'],
};

const pubCrawlGuestSignup: ReminderPubCrawlSignupRow = {
    id: 80,
    name: 'Tom Gast',
    email: 'tom@example.com',
    association: 'Gast',
    amount_tickets: 2,
    name_initials: '[]',
    pub_crawl_event_id: 12,
    payment_status: 'paid',
    directus_relations: null,
    is_member: false,
    group_name: 'Rood',
    created_at: '2026-11-01T12:00:00.000Z',
    updated_at: null,
};

const pubCrawlTickets: ReminderPubCrawlTicketRow[] = [
    {
        id: BigInt(501),
        signup_id: 80,
        qr_token: 'pc-qr-1',
        checked_in: false,
        checked_in_at: null,
        created_at: null,
        updated_at: null,
        name: 'Tom',
        initial: 'G',
    },
    {
        id: BigInt(502),
        signup_id: 80,
        qr_token: 'pc-qr-2',
        checked_in: false,
        checked_in_at: null,
        created_at: null,
        updated_at: null,
        name: 'Eva',
        initial: 'M',
    },
];

describe('event-reminder.utils', () => {
    it('formats Europe/Amsterdam dates reliably across UTC midnight', () => {
        const utcLateEvening = new Date('2026-07-10T22:30:00.000Z'); // 00:30 CEST on July 11
        expect(getAmsterdamDateString(0, utcLateEvening)).toBe('2026-07-11');
        expect(getAmsterdamDateString(3, utcLateEvening)).toBe('2026-07-14');
    });

    it('builds member link (/profiel/tickets) vs guest link (/activiteiten/bevestiging) with inline qrToken', () => {
        const memberPayload = buildActivityReminderPayload(sampleEvent, memberSignup, 0, 'https://salvemundi.nl/');
        const guestPayload = buildActivityReminderPayload(sampleEvent, guestSignup, 0, 'https://salvemundi.nl/');

        expect(memberPayload?.data.isEventDay).toBe(true);
        expect(memberPayload?.data.qrToken).toBe('r-7-member-token');
        expect(memberPayload?.data.hasAccount).toBe(true);
        expect(memberPayload?.data.ticketUrl).toBe('https://salvemundi.nl/profiel/tickets');

        expect(guestPayload?.data.isEventDay).toBe(true);
        expect(guestPayload?.data.qrToken).toBe('r-7-guest-token');
        expect(guestPayload?.data.hasAccount).toBe(false);
        expect(guestPayload?.data.ticketUrl).toBe(
            'https://salvemundi.nl/activiteiten/bevestiging?id=51&transaction_id=r-7-guest-token'
        );
    });

    it('builds pub crawl reminder with all inline ticket QRs and omits login wall for guests', () => {
        const guestMail = buildPubCrawlReminderPayload(
            samplePubCrawl,
            pubCrawlGuestSignup,
            pubCrawlTickets,
            0,
            'https://salvemundi.nl'
        );
        const memberMail = buildPubCrawlReminderPayload(
            samplePubCrawl,
            { ...pubCrawlGuestSignup, directus_relations: 'user-uuid-2' },
            pubCrawlTickets,
            0,
            'https://salvemundi.nl'
        );

        expect(guestMail?.data.tickets).toEqual([
            { name: 'Tom G.', qrToken: 'pc-qr-1' },
            { name: 'Eva M.', qrToken: 'pc-qr-2' },
        ]);
        expect(guestMail?.data.groupName).toBe('Rood');
        expect(guestMail?.data.ticketUrl).toBeUndefined();
        expect(memberMail?.data.ticketUrl).toBe('https://salvemundi.nl/profiel/tickets');
    });

    it('runs idempotently across repeated runs and releases claim on mail failure', async () => {
        const claimed = new Set<string>();
        const sent: ReminderMailRequest[] = [];
        let failFirstMail = false;

        const deps: EventReminderDeps = {
            isFlagActive: async () => true,
            getUpcomingEvents: async (days) => (days === 0 ? [sampleEvent] : []),
            getPaidEventSignups: async () => [memberSignup, guestSignup],
            getUpcomingPubCrawlEvents: async (days) => (days === 0 ? [samplePubCrawl] : []),
            getPaidPubCrawlSignupsWithTickets: async () => [
                { signup: pubCrawlGuestSignup, tickets: pubCrawlTickets },
            ],
            claimNotification: async (key) => {
                if (claimed.has(key)) return false;
                claimed.add(key);
                return true;
            },
            releaseNotification: async (key) => {
                claimed.delete(key);
            },
            sendMail: async (payload) => {
                if (failFirstMail) {
                    failFirstMail = false;
                    return false;
                }
                sent.push(payload);
                return true;
            },
            getPublicUrl: () => 'https://salvemundi.nl',
        };

        // Simulate transient failure on first recipient, then retry on second run
        failFirstMail = true;
        const firstRun = await runEventReminderCheck(deps, [3, 0]);
        expect(firstRun.sentCount).toBe(2); // guest activity + pub crawl succeeded; member released

        const secondRun = await runEventReminderCheck(deps, [3, 0]);
        expect(secondRun.sentCount).toBe(1); // only previously failed member retried

        const thirdRun = await runEventReminderCheck(deps, [3, 0]);
        expect(thirdRun.sentCount).toBe(0); // strictly idempotent on restart/rerun
        expect(sent).toHaveLength(3);
    });

    it('skips all activity and pub crawl reminders when mail_event_reminders flag is disabled', async () => {
        let queriesCalled = 0;
        const deps: EventReminderDeps = {
            isFlagActive: async (key) => {
                expect(key).toBe('mail_event_reminders');
                return false;
            },
            getUpcomingEvents: async () => { queriesCalled += 1; return [sampleEvent]; },
            getPaidEventSignups: async () => [memberSignup],
            getUpcomingPubCrawlEvents: async () => { queriesCalled += 1; return [samplePubCrawl]; },
            getPaidPubCrawlSignupsWithTickets: async () => [{ signup: pubCrawlGuestSignup, tickets: pubCrawlTickets }],
            claimNotification: async () => true,
            releaseNotification: async () => { },
            sendMail: async () => true,
            getPublicUrl: () => 'https://salvemundi.nl',
        };

        const res = await runEventReminderCheck(deps, [3, 0]);
        expect(res.sentCount).toBe(0);
        expect(queriesCalled).toBe(0);
    });
});
