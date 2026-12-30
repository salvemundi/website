import { describe, expect, it, mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const FRONTEND_SRC = join(import.meta.dir, '../apps/frontend/src');

process.env.BETTER_AUTH_SECRET = 'test-secret-voor-agenda-feed';

const activity = { name: 'Activiteit', event_date: '2027-01-14', event_time: '20:00', event_time_end: '21:00' };

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
let receivedOwner: unknown;

void mock.module('server-only', () => ({}));
void mock.module(`${FRONTEND_SRC}/server/services/activity-registration`, () => ({
    getActivities: async (owner?: unknown) => {
        receivedOwner = owner;
        return [
            { ...activity, id: 1, is_signed_up: Boolean(owner) },
            { ...activity, id: 2, is_signed_up: false },
        ];
    },
}));
void mock.module(`${FRONTEND_SRC}/server/internal/leden/leden-db.utils`, () => ({
    fetchUserIdByEmailDb: async (email: string) => (email === 'lid@example.com' ? ACCOUNT_ID : null),
}));
void mock.module(`${FRONTEND_SRC}/server/auth/auth-utils`, () => ({ getEnrichedSession: async () => null }));
void mock.module(`${FRONTEND_SRC}/server/utils/ratelimit`, () => ({ checkRateLimit: async () => ({ success: true }) }));
void mock.module(`${FRONTEND_SRC}/server/utils/request-utils`, () => ({
    resolveRequestOrigin: () => 'https://salvemundi.nl',
}));

const { GET } = await import('../apps/frontend/src/app/api/activiteiten/ics/route');
const { generateCalendarToken } = await import('../apps/frontend/src/server/auth/calendar-token');
const { ROUTES } = await import('../apps/frontend/src/lib/config/routes');

async function fetchFeed(query = ''): Promise<string> {
    const response = await GET(new Request(`https://salvemundi.nl/api/activiteiten/ics${query}`) as never);
    expect(response.status).toBe(200);
    return (await response.text()).replace(/\r\n /g, '');
}

describe('activiteiten agenda-feed', () => {
    it('linkt ingeschreven leden naar de ticketpagina', async () => {
        const feed = await fetchFeed(`?token=${generateCalendarToken('lid@example.com')}`);

        expect(feed).toContain('Bekijk je tickets op: https://salvemundi.nl/profiel/tickets');
        expect(feed).toContain('schrijf je in via: https://salvemundi.nl/activiteiten/2');
    });

    it('zoekt bij een agendatoken het account op', async () => {
        await fetchFeed(`?token=${generateCalendarToken('lid@example.com')}`);
        expect(receivedOwner).toEqual({ id: ACCOUNT_ID, email: 'lid@example.com' });

        await fetchFeed(`?token=${generateCalendarToken('onbekend@example.com')}`);
        expect(receivedOwner).toEqual({ id: null, email: 'onbekend@example.com' });
    });

    it('negeert een vervalst agendatoken', async () => {
        const [, signature] = generateCalendarToken('lid@example.com').split('.');
        const otherEmail = Buffer.from('ander@example.com').toString('base64url');

        await fetchFeed(`?token=${otherEmail}.${signature}`);
        expect(receivedOwner).toBeUndefined();
    });

    it('toont zonder token geen ticketlink', async () => {
        const feed = await fetchFeed();

        expect(feed).not.toContain(ROUTES.MY_TICKETS);
        expect(feed).toContain('https://salvemundi.nl/activiteiten/1');
    });

    it('verwijst naar een bestaande pagina', () => {
        expect(existsSync(join(FRONTEND_SRC, 'app/(secure)', ROUTES.MY_TICKETS, 'page.tsx'))).toBe(true);
    });
});
