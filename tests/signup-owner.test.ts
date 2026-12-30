import { Database } from 'bun:sqlite';
import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { join } from 'node:path';
import * as schema from '../packages/db/src/schema';

const FRONTEND_SRC = join(import.meta.dir, '../apps/frontend/src');
const { drizzle } = await import(Bun.resolveSync('drizzle-orm/pg-proxy', FRONTEND_SRC));
const { getTableConfig } = await import(Bun.resolveSync('drizzle-orm/pg-core', FRONTEND_SRC));

const MEMBER = { id: '00000000-0000-4000-8000-000000000001', email: 'lid@example.com' };
const OTHER = { id: '00000000-0000-4000-8000-000000000002', email: 'ander@example.com' };

// The real queries run against SQLite, so the tests check which rows come back instead of the generated SQL.
const sqlite = new Database(':memory:');
const db = drizzle(async (query: string, params: string[]) => ({ rows: sqlite.query(query).values(...params) }));

void mock.module('server-only', () => ({}));
void mock.module('@salvemundi/db', () => ({ db, schema }));
void mock.module(`${FRONTEND_SRC}/server/queries/activiteiten/beheer-activiteiten.queries`, () => ({
    getActivitiesInternal: async () => [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 1, type: 'pub_crawl' }, { id: 2, type: 'pub_crawl' }],
    getActivityByIdInternal: async () => null,
    getActivityBySlugInternal: async () => null,
}));
void mock.module(`${FRONTEND_SRC}/server/integrations/FinanceApiClient`, () => ({ financeApiClient: {} }));

const { getTicketsForOwner } = await import('../apps/frontend/src/server/services/member-tickets');
const { getActivities } = await import('../apps/frontend/src/server/services/activity-registration');

const TABLES = ['events', 'event_signups', 'pub_crawl_events', 'pub_crawl_signups', 'pub_crawl_tickets', 'trips', 'trip_signups'] as const;

function insert(table: (typeof TABLES)[number], row: Record<string, string | number>) {
    const columns = Object.keys(row);
    sqlite.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
}

for (const table of TABLES) {
    const columns = getTableConfig(schema[table]).columns.map((column: { name: string }) => `"${column.name}"`);
    sqlite.run(`CREATE TABLE ${table} (${columns.join(', ')})`);
}

beforeEach(() => {
    for (const table of TABLES) sqlite.run(`DELETE FROM ${table}`);
    const created_at = '2026-12-01T12:00:00.000Z';

    for (const id of [1, 2, 3]) {
        insert('events', { id, name: `Activiteit ${id}` });
        insert('pub_crawl_events', { id, name: `Kroegentocht ${id}` });
        insert('trips', { id, name: `Reis ${id}` });
    }

    // 1: linked to the member under another address, 2: someone else's, 3: the member's address without an account link.
    const signups = [
        { id: 1, email: 'oud-adres@example.com', directus_relations: MEMBER.id },
        { id: 2, email: OTHER.email, directus_relations: OTHER.id },
        { id: 3, email: 'Lid@Example.com' },
    ];
    for (const { id, email, ...link } of signups) {
        insert('event_signups', { id, event_id: id, participant_email: email, payment_status: 'paid', qr_token: `qr-${id}`, created_at, ...link });
        insert('pub_crawl_signups', { id, pub_crawl_event_id: id, email, name: 'Test', association: 'Test', amount_tickets: 1, name_initials: '[{"name":"Test","initial":"T"}]', payment_status: 'paid', created_at, ...link });
        insert('pub_crawl_tickets', { id, signup_id: id, name: 'Test', initial: 'T', qr_token: `kroeg-${id}` });
        insert('trip_signups', { id, trip_id: id, email, status: 'confirmed', created_at, ...link });
    }
});

async function ticketIds(owner: { id?: string | null; email?: string | null }) {
    const tickets = await getTicketsForOwner(owner);
    return tickets.map((ticket) => `${ticket.type}:${ticket.id}`).sort();
}

describe('tickets van een lid', () => {
    it('toont aanmeldingen op account-ID en op e-mailadres, niet die van een ander', async () => {
        expect(await ticketIds(MEMBER)).toEqual(['event:1', 'event:3', 'pub_crawl:1', 'pub_crawl:3', 'trip:1', 'trip:3']);
        expect(await ticketIds(OTHER)).toEqual(['event:2', 'pub_crawl:2', 'trip:2']);
    });

    it('geeft alleen de eigen QR-codes terug', async () => {
        const tokens = (await getTicketsForOwner(MEMBER)).map((ticket) => ticket.qr_token).filter(Boolean).sort();
        expect(tokens).toEqual(['kroeg-1', 'kroeg-3', 'qr-1', 'qr-3']);
    });

    it('zoekt zonder account-ID alleen op e-mailadres', async () => {
        expect(await ticketIds({ id: null, email: MEMBER.email })).toEqual(['event:3', 'pub_crawl:3', 'trip:3']);
    });

    it('geeft zonder identiteit niets terug', async () => {
        sqlite.run("UPDATE event_signups SET participant_email = ''");
        expect(await ticketIds({})).toEqual([]);
        expect(await ticketIds({ id: '', email: ' ' })).toEqual([]);
    });

    it('toont een niet-betaalde gekoppelde aanmelding niet', async () => {
        sqlite.run("UPDATE event_signups SET payment_status = 'open' WHERE id = 1");
        expect(await ticketIds(MEMBER)).not.toContain('event:1');
    });
});

describe('ingeschreven in de activiteitenlijst', () => {
    it('gebruikt dezelfde koppeling', async () => {
        const activities = await getActivities(MEMBER);
        expect(activities.map((activity) => activity.is_signed_up)).toEqual([true, false, true, true, false]);
    });
});
