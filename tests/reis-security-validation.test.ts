import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { COMMITTEES } from '../apps/frontend/src/shared/lib/permissions-config';
import type { Committee } from '../apps/frontend/src/shared/lib/permissions';

interface MockUser {
    id: string;
    email: string;
    committees: Committee[];
}

interface MockTrip {
    id: number;
    name: string;
    is_bus_trip: boolean;
    end_date: string | null;
    registration_open: boolean;
    registration_start_date: string | null;
    allow_final_payments: boolean;
    max_participants: number;
}

interface MockSignup {
    id: number;
    trip_id: number;
    first_name: string;
    last_name: string;
    email: string;
    status: 'registered' | 'waitlist' | 'confirmed' | 'cancelled';
    role: 'participant' | 'crew';
    deposit_paid: boolean;
    full_payment_paid: boolean;
    directus_relations: string | null;
    access_token: string | null;
    document_number: string | null;
}

interface MockActivity {
    id: number;
    trip_id: number;
    name: string;
    is_active: boolean;
    max_participants: number | null;
    max_selections: number | null;
}

const REIS_MEMBER: Committee[] = [{ id: 1, name: 'Reiscommissie', azure_group_id: COMMITTEES.REIS, is_leader: false }];
const REIS_LEADER: Committee[] = [{ id: 1, name: 'Reiscommissie', azure_group_id: COMMITTEES.REIS, is_leader: true }];

let currentUser: MockUser | null = null;
let mockTrips = new Map<number, MockTrip>();
let mockSignups = new Map<number, MockSignup>();
let mockActivities = new Map<number, MockActivity>();
let mockSignupActivities: Array<{ id: number; trip_signup_id: number; trip_activity_id: number; selected_options: unknown }> = [];
let nextSignupId = 100;
let nextActivitySignupId = 500;
let redisLockToken: string | null = null;
let redisEvalCalls = 0;

function resetFixtures(): void {
    currentUser = null;
    nextSignupId = 100;
    nextActivitySignupId = 500;
    redisLockToken = null;
    redisEvalCalls = 0;

    mockTrips = new Map<number, MockTrip>([
        [
            10,
            {
                id: 10,
                name: 'Vliegreis Japan 2027',
                is_bus_trip: false,
                end_date: '2027-05-20',
                registration_open: true,
                registration_start_date: null,
                allow_final_payments: false,
                max_participants: 30,
            },
        ],
        [
            11,
            {
                id: 11,
                name: 'Busreis Praag 2027',
                is_bus_trip: true,
                end_date: '2027-06-10',
                registration_open: true,
                registration_start_date: null,
                allow_final_payments: false,
                max_participants: 40,
            },
        ],
    ]);

    mockSignups = new Map<number, MockSignup>([
        [
            1,
            {
                id: 1,
                trip_id: 10,
                first_name: 'Alice',
                last_name: 'Tester',
                email: 'alice@example.com',
                status: 'confirmed',
                role: 'participant',
                deposit_paid: true,
                full_payment_paid: false,
                directus_relations: null,
                access_token: 'secret-guest-token-1',
                document_number: 'NL999888777',
            },
        ],
        [
            2,
            {
                id: 2,
                trip_id: 11,
                first_name: 'Bob',
                last_name: 'Bus',
                email: 'bob@example.com',
                status: 'confirmed',
                role: 'participant',
                deposit_paid: true,
                full_payment_paid: false,
                directus_relations: null,
                access_token: 'secret-guest-token-2',
                document_number: null,
            },
        ],
        [
            3,
            {
                id: 3,
                trip_id: 10,
                first_name: 'Carol',
                last_name: 'Paid',
                email: 'carol@example.com',
                status: 'confirmed',
                role: 'participant',
                deposit_paid: true,
                full_payment_paid: true,
                directus_relations: null,
                access_token: 'secret-guest-token-3',
                document_number: 'NL111222333',
            },
        ],
        [
            4,
            {
                id: 4,
                trip_id: 10,
                first_name: 'Dave',
                last_name: 'Cancelled',
                email: 'cancelled@example.com',
                status: 'cancelled',
                role: 'participant',
                deposit_paid: false,
                full_payment_paid: false,
                directus_relations: null,
                access_token: 'secret-guest-token-4',
                document_number: null,
            },
        ],
    ]);

    mockActivities = new Map<number, MockActivity>([
        [201, { id: 201, trip_id: 10, name: 'Sushi Workshop', is_active: true, max_participants: 2, max_selections: 1 }],
        [202, { id: 202, trip_id: 10, name: 'Inactieve Tour', is_active: false, max_participants: 10, max_selections: null }],
        [203, { id: 203, trip_id: 10, name: 'Volle Excursie', is_active: true, max_participants: 1, max_selections: null }],
        [299, { id: 299, trip_id: 11, name: 'Andere Reis Activiteit', is_active: true, max_participants: 10, max_selections: null }],
    ]);

    mockSignupActivities = [
        { id: 401, trip_signup_id: 3, trip_activity_id: 203, selected_options: {} },
    ];
}

function createFakeDb() {
    const createExecutor = () => ({
        query: {
            trips: {
                findFirst: async () => ({ name: 'Geheime Bestuursreis' }),
            },
        },
        select: (cols?: Record<string, unknown>) => ({
            from: (table: { _name?: string } | Record<string, unknown>) => {
                const isActivities = table === mockSchema.trip_activities;
                const isSignupActivities = table === mockSchema.trip_signup_activities;
                const isSignups = table === mockSchema.trip_signups;
                const isFeatureFlags = table === mockSchema.feature_flags;

                const makeResult = (whereArg?: unknown) => {
                    if (isFeatureFlags) {
                        return [{ id: 1, is_active: true }];
                    }
                    if (isSignups) {
                        const rows = Array.from(mockSignups.values()).filter((s) => {
                            const tripFilter = extractEq(whereArg, 'trip_id');
                            return tripFilter === undefined || s.trip_id === tripFilter;
                        });
                        return rows;
                    }
                    if (isActivities) {
                        const ids = extractInArray(whereArg, 'id');
                        const rows = Array.from(mockActivities.values()).filter((a) =>
                            ids ? ids.includes(a.id) : true
                        );
                        return rows;
                    }
                    if (isSignupActivities) {
                        if (cols && 'count' in cols) {
                            const actId = extractEq(whereArg, 'trip_activity_id');
                            const count = mockSignupActivities.filter((sa) => {
                                if (actId !== undefined && sa.trip_activity_id !== actId) return false;
                                const owner = mockSignups.get(sa.trip_signup_id);
                                return owner && owner.status !== 'cancelled';
                            }).length;
                            return [{ count }];
                        }
                        const signupId = extractEq(whereArg, 'trip_signup_id');
                        return mockSignupActivities.filter((sa) =>
                            signupId === undefined ? true : sa.trip_signup_id === signupId
                        );
                    }
                    return [];
                };

                const builder = {
                    innerJoin: () => builder,
                    where: (whereArg: unknown) => {
                        const res = makeResult(whereArg);
                        return Object.assign(Promise.resolve(res), {
                            limit: async (n: number) => res.slice(0, n),
                        });
                    },
                    limit: async (n: number) => makeResult().slice(0, n),
                };
                return builder;
            },
        }),
        update: (table: unknown) => ({
            set: (values: Record<string, unknown>) => ({
                where: async (whereArg: unknown) => {
                    if (table === mockSchema.trip_signups) {
                        const id = extractEq(whereArg, 'id');
                        const existing = typeof id === 'number' ? mockSignups.get(id) : undefined;
                        if (existing) {
                            Object.assign(existing, values);
                        }
                        return { count: existing ? 1 : 0 };
                    }
                    if (table === mockSchema.trip_signup_activities) {
                        const id = extractEq(whereArg, 'id');
                        const existing = mockSignupActivities.find((r) => r.id === id);
                        if (existing) {
                            Object.assign(existing, values);
                        }
                        return { count: existing ? 1 : 0 };
                    }
                    return { count: 1 };
                },
            }),
        }),
        insert: (table: unknown) => ({
            values: async (values: Record<string, unknown> | Array<Record<string, unknown>>) => {
                if (table === mockSchema.trip_signup_activities) {
                    const list = Array.isArray(values) ? values : [values];
                    for (const row of list) {
                        mockSignupActivities.push({
                            id: nextActivitySignupId++,
                            trip_signup_id: Number(row.trip_signup_id),
                            trip_activity_id: Number(row.trip_activity_id),
                            selected_options: row.selected_options ?? {},
                        });
                    }
                }
                return { count: 1 };
            },
        }),
        delete: (table: unknown) => ({
            where: async (whereArg: unknown) => {
                if (table === mockSchema.trip_signup_activities) {
                    const ids = extractInArray(whereArg, 'id');
                    if (ids) {
                        mockSignupActivities = mockSignupActivities.filter((r) => !ids.includes(r.id));
                    }
                }
                return { count: 1 };
            },
        }),
        transaction: async <T>(fn: (tx: ReturnType<typeof createExecutor>) => Promise<T>): Promise<T> =>
            fn(createExecutor()),
    });

    return createExecutor();
}

const mockSchema = {
    trips: { id: 'id', name: 'name' },
    trip_signups: { id: 'id', trip_id: 'trip_id', email: 'email', status: 'status', directus_relations: 'directus_relations' },
    trip_activities: { id: 'id', trip_id: 'trip_id', name: 'name', is_active: 'is_active', max_participants: 'max_participants', max_selections: 'max_selections' },
    trip_signup_activities: { id: 'id', trip_signup_id: 'trip_signup_id', trip_activity_id: 'trip_activity_id', selected_options: 'selected_options' },
    feature_flags: { id: 'id', is_active: 'is_active', route_match: 'route_match' },
};

function extractEq(expr: unknown, field: string): unknown {
    if (!expr || typeof expr !== 'object') return undefined;
    const obj = expr as { op?: string; field?: string; value?: unknown; args?: unknown[] };
    if (obj.op === 'eq' && obj.field === field) return obj.value;
    if (Array.isArray(obj.args)) {
        for (const a of obj.args) {
            const found = extractEq(a, field);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}

function extractInArray(expr: unknown, field: string): number[] | undefined {
    if (!expr || typeof expr !== 'object') return undefined;
    const obj = expr as { op?: string; field?: string; values?: number[]; args?: unknown[] };
    if (obj.op === 'inArray' && obj.field === field) return obj.values;
    if (Array.isArray(obj.args)) {
        for (const a of obj.args) {
            const found = extractInArray(a, field);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}

const fakeDb = createFakeDb();

// Pre-load validations with real drizzle-orm & drizzle-zod before mocking DB layer for actions
await import('../packages/validations/src/schema/trip.zod');
await import('../packages/validations/src/schema/beheer-trip.zod');

mock.module('server-only', () => ({}));
mock.module('next/cache', () => ({
    revalidatePath: () => undefined,
    revalidateTag: () => undefined,
    unstable_noStore: () => undefined,
}));
mock.module('drizzle-orm', () => ({
    eq: (field: string, value: unknown) => ({ op: 'eq', field, value }),
    ne: (field: string, value: unknown) => ({ op: 'ne', field, value }),
    and: (...args: unknown[]) => ({ op: 'and', args }),
    or: (...args: unknown[]) => ({ op: 'or', args }),
    inArray: (field: string, values: number[]) => ({ op: 'inArray', field, values }),
    notInArray: (field: string, values: number[]) => ({ op: 'notInArray', field, values }),
    desc: (field: string) => ({ op: 'desc', field }),
    asc: (field: string) => ({ op: 'asc', field }),
    isNull: (field: string) => ({ op: 'isNull', field }),
    isNotNull: (field: string) => ({ op: 'isNotNull', field }),
    gt: (field: string, value: unknown) => ({ op: 'gt', field, value }),
    gte: (field: string, value: unknown) => ({ op: 'gte', field, value }),
    lt: (field: string, value: unknown) => ({ op: 'lt', field, value }),
    lte: (field: string, value: unknown) => ({ op: 'lte', field, value }),
    ilike: (field: string, value: unknown) => ({ op: 'ilike', field, value }),
    sql: () => ({ op: 'sql' }),
}));
mock.module('@salvemundi/db', () => ({
    db: fakeDb,
    schema: mockSchema,
}));
mock.module('@/server/utils/ratelimit', () => ({
    checkRateLimit: async () => ({ success: true }),
}));
mock.module('@/server/utils/logger', () => ({
    safeConsoleError: () => undefined,
}));
mock.module('@/server/utils/error-telemetry', () => ({
    dispatchServerTelemetryEvent: async () => undefined,
}));
mock.module('@/server/utils/audit-logger', () => ({
    logAuditEvent: async () => undefined,
    logFrontendAction: async () => undefined,
}));
const fakeRedisClient = {
    set: async (_key: string, token: string) => {
        redisLockToken = token;
        return 'OK';
    },
    eval: async (_lua: string, _numKeys: number, _key: string, token: string) => {
        redisEvalCalls++;
        if (redisLockToken === token) {
            redisLockToken = null;
            return 1;
        }
        return 0;
    },
    del: async () => 1,
};

mock.module('@/server/auth/redis-client', () => ({
    getRedis: async () => fakeRedisClient,
    getReadyRedis: async () => fakeRedisClient,
    markRedisUnavailable: () => undefined,
}));
mock.module('@/server/auth/auth-utils', () => ({
    getEnrichedSession: async () => (currentUser ? { user: currentUser } : null),
    requireBeheerFeature: async (feature: string) => {
        if (!currentUser) {
            throw new Error(`Geen toegang tot ${feature}`);
        }
        const hasReis = currentUser.committees.some((c) => c.azure_group_id === COMMITTEES.REIS);
        if (!hasReis) {
            throw new Error(`Geen toegang tot ${feature}`);
        }
        const isLeader = currentUser.committees.some(
            (c) => c.azure_group_id === COMMITTEES.REIS && c.is_leader
        );
        return { user: currentUser, isLeader };
    },
}));
mock.module('@/server/internal/reis/reis-access', () => ({
    validateTripSignupAccess: async (signupId: number, token?: string) => {
        const signup = mockSignups.get(signupId);
        if (!signup) return { authorized: false as const, error: 'Aanmelding niet gevonden.' };
        if (token && signup.access_token === token) {
            return { authorized: true as const, signup, viaToken: true };
        }
        return { authorized: false as const, error: 'Geen toegang.' };
    },
}));
mock.module('@/server/internal/reis/reis-trip-db.utils', () => ({
    fetchTripByIdDb: async (id: number) => mockTrips.get(id) ?? null,
    fetchFullTripsDb: async () => Array.from(mockTrips.values()),
    createTripDb: async () => 99,
    updateTripDb: async () => true,
    deleteTripDb: async () => true,
}));
mock.module('@/server/internal/reis/reis-signup-db.utils', () => ({
    fetchAllTripSignupsDb: async (tripId: number) =>
        Array.from(mockSignups.values()).filter((s) => s.trip_id === tripId),
    fetchTripSignupByIdDb: async (id: number) => mockSignups.get(id) ?? null,
    fetchTripSignupActivitiesDb: async () => [],
    fetchSelectedSignupActivitiesDb: async (signupId: number) =>
        mockSignupActivities.filter((sa) => sa.trip_signup_id === signupId),
    updateTripSignupDb: async (id: number, data: Partial<MockSignup>) => {
        const existing = mockSignups.get(id);
        if (!existing) return false;
        Object.assign(existing, data);
        return true;
    },
    deleteTripSignupDb: async () => true,
    hasActiveTripSignupDb: async (tripId: number, identity: { userId?: string | null; email?: string | null }) => {
        const emailLower = identity.email?.trim().toLowerCase() ?? '';
        return Array.from(mockSignups.values()).some(
            (s) =>
                s.trip_id === tripId &&
                s.status !== 'cancelled' &&
                ((identity.userId && s.directus_relations === identity.userId) ||
                    (emailLower !== '' && s.email.toLowerCase() === emailLower))
        );
    },
    countActiveTripParticipantsDb: async (tripId: number) =>
        Array.from(mockSignups.values()).filter(
            (s) => s.trip_id === tripId && (s.status === 'confirmed' || s.status === 'registered')
        ).length,
    insertTripSignupDb: async (payload: Partial<MockSignup>) => {
        const id = nextSignupId++;
        mockSignups.set(id, {
            id,
            trip_id: Number(payload.trip_id),
            first_name: payload.first_name ?? '',
            last_name: payload.last_name ?? '',
            email: payload.email ?? '',
            status: payload.status ?? 'registered',
            role: payload.role ?? 'participant',
            deposit_paid: false,
            full_payment_paid: false,
            directus_relations: payload.directus_relations ?? null,
            access_token: payload.access_token ?? null,
            document_number: null,
        });
        return id;
    },
}));
mock.module('@/server/internal/leden/leden-db.utils', () => ({
    fetchUserCommitteesDb: async () => [],
}));
mock.module('@/server/queries/reis/public-reis.queries', () => ({
    getReisSiteSettings: async () => ({ show: true }),
    getUpcomingTrips: async () => Array.from(mockTrips.values()),
}));
mock.module('@/lib/config/feature-flags', () => ({
    FLAGS_CACHE_KEY: 'feature_flags',
    isAccEnvironment: () => false,
}));

const { updateSignupDetails, syncSignupActivities } = await import(
    '../apps/frontend/src/server/actions/events/reis/reis-payment.actions'
);
const { createTripSignup } = await import(
    '../apps/frontend/src/server/actions/events/reis/reis-mutations.actions'
);
const { toggleReisVisibility } = await import(
    '../apps/frontend/src/server/actions/beheer/reis/beheer-reis-core.actions'
);
const { updateSignupStatus } = await import(
    '../apps/frontend/src/server/actions/beheer/reis/beheer-reis-signups.actions'
);
const { sendBulkTripEmail } = await import(
    '../apps/frontend/src/server/actions/beheer/reis/beheer-reis-mail.actions'
);
const { GET: getFinanceStatus } = await import(
    '../apps/frontend/src/app/api/finance/status/[id]/route'
);
const { generateMetadata: generateActiviteitenMetadata } = await import(
    '../apps/frontend/src/app/beheer/reis/activiteiten/page'
);

const BASE_DETAILS = {
    first_name: 'Alice',
    last_name: 'Tester',
    phone_number: '+31612345678',
    date_of_birth: '2000-05-10',
    extra_luggage: false,
    allergies: '',
    special_notes: '',
    willing_to_drive: false,
};

describe('Reis security & validation hardening', () => {
    beforeEach(() => {
        resetFixtures();
    });

    it('updateSignupDetails rejects flight trip when client spoofs is_bus_trip: true without passport', async () => {
        const res = await updateSignupDetails(
            1,
            {
                ...BASE_DETAILS,
                is_bus_trip: true,
                id_document: 'none',
                document_number: null,
                document_expiry_date: null,
            },
            'secret-guest-token-1'
        );
        assert.equal(res.success, false);
    });

    it('updateSignupDetails rejects invalid date string and passport expiring before trip.end_date, accepts valid date', async () => {
        const invalidRes = await updateSignupDetails(
            1,
            {
                ...BASE_DETAILS,
                is_bus_trip: false,
                id_document: 'passport',
                document_number: 'NL123456789',
                document_expiry_date: 'invalid',
            },
            'secret-guest-token-1'
        );
        assert.equal(invalidRes.success, false);

        const expiredRes = await updateSignupDetails(
            1,
            {
                ...BASE_DETAILS,
                is_bus_trip: false,
                id_document: 'passport',
                document_number: 'NL123456789',
                document_expiry_date: '2027-05-19',
            },
            'secret-guest-token-1'
        );
        assert.equal(expiredRes.success, false);

        const validFlightRes = await updateSignupDetails(
            1,
            {
                ...BASE_DETAILS,
                is_bus_trip: false,
                id_document: 'passport',
                document_number: 'NL123456789',
                document_expiry_date: '2027-05-25',
            },
            'secret-guest-token-1'
        );
        assert.equal(validFlightRes.success, true);

        const validBusRes = await updateSignupDetails(
            2,
            {
                ...BASE_DETAILS,
                is_bus_trip: false,
                id_document: 'none',
                document_number: null,
                document_expiry_date: null,
            },
            'secret-guest-token-2'
        );
        assert.equal(validBusRes.success, true);
    });

    it('syncSignupActivities enforces trip ownership, active status, capacity, max_selections, and full_payment_paid', async () => {
        const crossTrip = await syncSignupActivities(1, [{ activityId: 299, options: {} }], 'secret-guest-token-1');
        assert.equal(crossTrip.success, false);

        const inactive = await syncSignupActivities(1, [{ activityId: 202, options: {} }], 'secret-guest-token-1');
        assert.equal(inactive.success, false);

        const fullCap = await syncSignupActivities(1, [{ activityId: 203, options: {} }], 'secret-guest-token-1');
        assert.equal(fullCap.success, false);

        const tooManyOpts = await syncSignupActivities(
            1,
            [{ activityId: 201, options: { opt1: true, opt2: true } }],
            'secret-guest-token-1'
        );
        assert.equal(tooManyOpts.success, false);

        const paidBlocked = await syncSignupActivities(3, [{ activityId: 201, options: {} }], 'secret-guest-token-3');
        assert.equal(paidBlocked.success, false);

        const valid = await syncSignupActivities(
            1,
            [{ activityId: 201, options: { opt1: true } }],
            'secret-guest-token-1'
        );
        assert.equal(valid.success, true);
        assert.ok(redisEvalCalls >= 1);
    });

    it('createTripSignup blocks duplicate active guest email (case-insensitive) and allows re-signup after cancellation', async () => {
        const dup = await createTripSignup(
            {
                trip_id: 10,
                first_name: 'Alice',
                last_name: 'Duplicate',
                email: 'ALICE@example.com',
                phone_number: '+31612345678',
                date_of_birth: '2000-05-10',
                terms_accepted: true,
            },
            10
        );
        assert.equal(dup.success, false);

        const reSignup = await createTripSignup(
            {
                trip_id: 10,
                first_name: 'Dave',
                last_name: 'Returned',
                email: 'CANCELLED@example.com',
                phone_number: '+31612345678',
                date_of_birth: '2000-05-10',
                terms_accepted: true,
            },
            10
        );
        assert.equal(reSignup.success, true);
    });

    it('toggleReisVisibility blocks regular REIS member and allows REIS leader', async () => {
        currentUser = { id: 'member-1', email: 'm@salvemundi.nl', committees: REIS_MEMBER };
        const memberRes = await toggleReisVisibility();
        assert.equal(memberRes.success, false);

        currentUser = { id: 'leader-1', email: 'l@salvemundi.nl', committees: REIS_LEADER };
        const leaderRes = await toggleReisVisibility();
        assert.equal(leaderRes.success, true);
    });

    it('updateSignupStatus rejects invalid enum and sendBulkTripEmail rejects recipients outside trip', async () => {
        currentUser = { id: 'leader-1', email: 'l@salvemundi.nl', committees: REIS_LEADER };

        const badStatus = await updateSignupStatus(1, 'invalid_status');
        assert.equal(badStatus.success, false);

        const prevMailUrl = process.env.MAIL_SERVICE_URL;
        const prevToken = process.env.INTERNAL_SERVICE_TOKEN;
        process.env.MAIL_SERVICE_URL = 'http://mail-service.internal';
        process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-token';

        try {
            const badRecipient = await sendBulkTripEmail({
                tripId: 10,
                recipients: [{ email: 'stranger@external.test', name: 'Stranger' }],
                subject: 'Test',
                message: 'Hallo',
            });
            assert.equal(badRecipient.success, false);
        } finally {
            process.env.MAIL_SERVICE_URL = prevMailUrl;
            process.env.INTERNAL_SERVICE_TOKEN = prevToken;
        }
    });

    it('/api/finance/status/[id] rejects path injection with 400 and fails closed when env vars are missing', async () => {
        const req = new Request('http://localhost/api/finance/status/test') as Parameters<typeof getFinanceStatus>[0];

        const traversal = await getFinanceStatus(req, { params: Promise.resolve({ id: '../payments' }) });
        assert.equal(traversal.status, 400);

        const encodedTraversal = await getFinanceStatus(req, { params: Promise.resolve({ id: '%2e%2e' }) });
        assert.equal(encodedTraversal.status, 400);

        const prevUrl = process.env.FINANCE_SERVICE_URL;
        const prevToken = process.env.INTERNAL_SERVICE_TOKEN;
        delete process.env.FINANCE_SERVICE_URL;
        delete process.env.INTERNAL_SERVICE_TOKEN;

        try {
            const missingEnv = await getFinanceStatus(req, { params: Promise.resolve({ id: 'tr_valid123' }) });
            assert.equal(missingEnv.status, 500);
        } finally {
            if (prevUrl !== undefined) process.env.FINANCE_SERVICE_URL = prevUrl;
            if (prevToken !== undefined) process.env.INTERNAL_SERVICE_TOKEN = prevToken;
        }
    });

    it('activiteiten generateMetadata does not leak trip name when unauthorized or tripId is invalid', async () => {
        currentUser = null;
        const unauthMeta = await generateActiviteitenMetadata({
            searchParams: Promise.resolve({ tripId: '10' }),
        });
        assert.equal(unauthMeta.title, 'Reis activiteiten beheer | SV Salve Mundi');

        currentUser = { id: 'leader-1', email: 'l@salvemundi.nl', committees: REIS_LEADER };
        const invalidIdMeta = await generateActiviteitenMetadata({
            searchParams: Promise.resolve({ tripId: 'abc' }),
        });
        assert.equal(invalidIdMeta.title, 'Reis activiteiten beheer | SV Salve Mundi');
    });
});
