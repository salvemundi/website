import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

interface MockSession {
    user: {
        id: string;
        email: string;
    };
}

let currentSession: MockSession | null = null;

const mockGetEnrichedSession = mock(async () => currentSession);
const mockServiceGetActivities = mock(async (_owner?: MockSession['user'], _options?: unknown) => []);
const mockServiceCheckUserSignupStatus = mock(
    async (_eventId: number, _owner: MockSession['user']) => ({
        isSignedUp: true,
        id: 42,
        qrToken: 'qr-secret-token',
        paymentStatus: 'paid',
    })
);
const mockDbSelect = mock(() => ({
    from: () => ({
        innerJoin: () => ({
            innerJoin: () => ({
                where: async () => [],
            }),
        }),
    }),
}));

mock.module('server-only', () => ({}));
mock.module('next/cache', () => ({
    unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
    revalidatePath: mock(() => {}),
    revalidateTag: mock(() => {}),
}));
mock.module('@/server/auth/auth-utils', () => ({
    getEnrichedSession: mockGetEnrichedSession,
}));
mock.module('@/server/services/activity-registration', () => ({
    getActivities: mockServiceGetActivities,
    getActivityById: mock(async () => null),
    getActivityBySlug: mock(async () => null),
    getActivitySignupCount: mock(async () => 0),
    checkUserSignupStatus: mockServiceCheckUserSignupStatus,
    signupForActivityForUser: mock(async () => ({ success: false })),
}));
mock.module('@salvemundi/db', () => ({
    db: {
        select: mockDbSelect,
    },
    schema: {
        pub_crawl_tickets: {
            id: 'id',
            signup_id: 'signup_id',
            name: 'name',
            initial: 'initial',
            qr_token: 'qr_token',
        },
        pub_crawl_signups: {
            id: 'id',
            pub_crawl_event_id: 'pub_crawl_event_id',
            email: 'email',
            directus_relations: 'directus_relations',
            payment_status: 'payment_status',
        },
        pub_crawl_events: {
            id: 'id',
            name: 'name',
        },
    },
}));

const { getActivities, checkUserSignupStatus } = await import(
    '../apps/frontend/src/server/queries/activiteiten/public-activiteiten.queries'
);
const { getKroegentochtTickets } = await import(
    '../apps/frontend/src/server/actions/events/kroegentocht/kroegentocht-public.actions'
);
const { encodeTicketCookie, decodeTicketCookie } = await import(
    '../apps/frontend/src/server/internal/kroegentocht/kroegentocht-ticket-access.utils'
);
const { resolveSignupStatus } = await import(
    '../apps/frontend/src/server/internal/activiteiten/signup-status.utils'
);

const repoRoot = path.resolve(import.meta.dir, '..');

function readRepoFile(relativePath: string): string {
    return readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

describe('Server-only & Server Action boundary guards (K1, K2, H4, BeheerGuard)', () => {
    const serverOnlyModules = [
        'apps/frontend/src/server/queries/commissies/beheer-commissies.queries.ts',
        'apps/frontend/src/server/queries/commissies/public-committees.queries.ts',
        'apps/frontend/src/server/queries/nda/beheer-nda.queries.ts',
        'apps/frontend/src/server/queries/activiteiten/public-activiteiten.queries.ts',
        'apps/frontend/src/server/queries/beheer/feature-flags.queries.ts',
        'apps/frontend/src/server/queries/intro/public-intro.queries.ts',
        'apps/frontend/src/server/queries/kroegentocht/public-kroegentocht.queries.ts',
        'apps/frontend/src/server/queries/reis/public-reis.queries.ts',
        'apps/frontend/src/server/queries/safe-havens/public-safe-havens.queries.ts',
        'apps/frontend/src/server/queries/stickers/public-stickers.queries.ts',
        'apps/frontend/src/server/queries/vacancies/public-vacancies.queries.ts',
        'apps/frontend/src/server/queries/webshop/public-webshop.queries.ts',
        'apps/frontend/src/server/queries/website/public-website.queries.ts',
        'apps/frontend/src/components/ui/beheer/BeheerGuard.tsx',
        'apps/frontend/src/server/actions/beheer/nda/nda-expiry.utils.ts',
    ];

    for (const relPath of serverOnlyModules) {
        it(`${relPath} is server-only and not a 'use server' module`, () => {
            const source = readRepoFile(relPath);
            expect(source).toContain("import 'server-only'");
            expect(source).not.toMatch(/['"]use server['"]/);
        });
    }

    it('public-reis.queries.ts does not export getTripSignupsInternal', () => {
        const source = readRepoFile(
            'apps/frontend/src/server/queries/reis/public-reis.queries.ts'
        );
        expect(source).not.toMatch(/export\s+async\s+function\s+getTripSignupsInternal\b/);
    });

    it('beheer-nda-signatures.actions.ts does not export runNdaExpiryCheckInternal', () => {
        const source = readRepoFile(
            'apps/frontend/src/server/actions/beheer/nda/beheer-nda-signatures.actions.ts'
        );
        expect(source).not.toMatch(/export\s+async\s+function\s+runNdaExpiryCheckInternal\b/);
    });
});

describe('Public activity & kroegentocht Server Actions derive identity from session (K3)', () => {
    beforeEach(() => {
        currentSession = null;
        mockGetEnrichedSession.mockClear();
        mockServiceGetActivities.mockClear();
        mockServiceCheckUserSignupStatus.mockClear();
        mockDbSelect.mockClear();
    });

    it('getActivities passes no owner when unauthenticated', async () => {
        await getActivities({ includePast: true, forPublicList: true });

        expect(mockGetEnrichedSession).toHaveBeenCalledTimes(1);
        expect(mockServiceGetActivities).toHaveBeenCalledWith(undefined, {
            includePast: true,
            forPublicList: true,
        });
    });

    it('getActivities passes the authenticated session user', async () => {
        currentSession = { user: { id: 'user-1', email: 'lid@salvemundi.nl' } };

        await getActivities({ forPublicList: true });

        expect(mockServiceGetActivities).toHaveBeenCalledWith({ id: 'user-1', email: 'lid@salvemundi.nl' }, {
            forPublicList: true,
        });
    });

    it('checkUserSignupStatus returns isSignedUp=false without calling service when unauthenticated', async () => {
        const result = await checkUserSignupStatus(99);

        expect(result).toEqual({ isSignedUp: false });
        expect(mockServiceCheckUserSignupStatus).not.toHaveBeenCalled();
    });

    it('checkUserSignupStatus uses session email and userId when authenticated', async () => {
        currentSession = { user: { id: 'user-7', email: 'member@salvemundi.nl' } };

        const result = await checkUserSignupStatus(99);

        expect(mockServiceCheckUserSignupStatus).toHaveBeenCalledWith(
            99,
            { id: 'user-7', email: 'member@salvemundi.nl' }
        );
        expect(result.isSignedUp).toBe(true);
    });

    it('getKroegentochtTickets returns empty array without querying DB when unauthenticated', async () => {
        const result = await getKroegentochtTickets();

        expect(result).toEqual([]);
        expect(mockDbSelect).not.toHaveBeenCalled();
    });

    it('getKroegentochtTickets queries DB when authenticated', async () => {
        currentSession = { user: { id: 'user-3', email: 'kroeg@salvemundi.nl' } };

        const result = await getKroegentochtTickets();

        expect(result).toEqual([]);
        expect(mockDbSelect).toHaveBeenCalledTimes(1);
    });

    it('fails closed when session has empty email on checkUserSignupStatus and getKroegentochtTickets', async () => {
        currentSession = { user: { id: 'user-empty', email: '' } };

        const signupResult = await checkUserSignupStatus(99);
        const ticketResult = await getKroegentochtTickets();

        expect(signupResult).toEqual({ isSignedUp: false });
        expect(ticketResult).toEqual([]);
        expect(mockServiceCheckUserSignupStatus).not.toHaveBeenCalled();
        expect(mockDbSelect).not.toHaveBeenCalled();
    });
});

describe('Guest ticket HMAC cookie & ?token= confirmation flows remain intact (K3)', () => {
    it('encodes and decodes signed guest kroegentocht ticket cookies and rejects tampering', () => {
        const previousSecret = process.env.BETTER_AUTH_SECRET;
        process.env.BETTER_AUTH_SECRET = 'test-hmac-secret-at-least-32-chars-long';

        try {
            const cookieValue = encodeTicketCookie([101, 202, 101]);
            expect(decodeTicketCookie(cookieValue)).toEqual([101, 202]);

            const [body, sig] = cookieValue.split('.');
            const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
            expect(decodeTicketCookie(`${body}.${tamperedSig}`)).toEqual([]);
            expect(decodeTicketCookie(undefined)).toEqual([]);
            expect(decodeTicketCookie('malformed-cookie')).toEqual([]);
        } finally {
            if (previousSecret === undefined) {
                delete process.env.BETTER_AUTH_SECRET;
            } else {
                process.env.BETTER_AUTH_SECRET = previousSecret;
            }
        }
    });

    it('resolves guest ?token= confirmation without session while rejecting unknown tokens', async () => {
        const paidResult = await resolveSignupStatus(undefined, 'tr_guest123', {
            isValidToken: (t) => /^tr_[a-zA-Z0-9]+$/.test(t),
            fetchFinanceStatus: async () => ({
                payment_status: 'paid',
                product_type: 'activity',
                registration: 77,
            }),
            findTransactionByToken: async () => null,
            fetchEventSignupById: async (id) => ({
                id,
                qr_token: 'qr-guest-77',
                payment_status: 'paid',
            }) as never,
            fetchPubCrawlSignupById: async () => null,
            fetchTripSignupById: async () => null,
            getSessionUser: async () => null,
        });

        expect(paidResult.status).toBe('paid');
        expect((paidResult.signup as { qr_token?: string } | undefined)?.qr_token).toBe('qr-guest-77');

        const invalidResult = await resolveSignupStatus(undefined, '../bad', {
            isValidToken: (t) => /^tr_[a-zA-Z0-9]+$/.test(t),
            fetchFinanceStatus: async () => null,
            findTransactionByToken: async () => null,
            fetchEventSignupById: async () => null,
            fetchPubCrawlSignupById: async () => null,
            fetchTripSignupById: async () => null,
            getSessionUser: async () => null,
        });

        expect(invalidResult.status).toBe('error');
        expect(invalidResult.signup).toBeUndefined();
    });
});
