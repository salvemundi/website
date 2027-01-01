import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import Fastify, { type FastifyInstance } from 'fastify';
import { PaymentSuccessEventSchema } from '@salvemundi/validations';
import * as schema from '@salvemundi/db/schema';
import { and, eq, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { resolveRegistrationStatusUpdate } from '../src/services/registration-status.utils.js';

mock.module('@salvemundi/db', () => ({
    schema,
    db: {},
    eq,
    and,
    or,
    ne,
    isNull,
    notInArray,
    sql,
}));

interface MockTransaction {
    id: number;
    mollie_id: string;
    payment_status: string | null;
    approval_status: string | null;
    user_id: string | null;
    email: string | null;
    first_name: string | null;
    last_name: string | null;
    product_type: string | null;
    coupon_code: string | null;
    product_name: string | null;
    amount: number | null;
    registration: number | null;
    pub_crawl_signup: number | null;
    trip_signup: number | null;
    webshop_preorder: number | null;
    access_token: string | null;
}

interface MockTrip {
    id: number;
    name: string;
    base_price: number;
    crew_discount: number;
    deposit_amount: number;
    allow_deposit_payments: boolean;
    allow_final_payments: boolean;
}

interface MockTripSignup {
    id: number;
    trip_id: number;
    first_name: string;
    last_name: string;
    email: string;
    status: string;
    role: string;
    deposit_paid: boolean;
    full_payment_paid: boolean;
    deposit_email_sent: boolean;
    final_email_sent: boolean;
    access_token: string | null;
    directus_relations: string | null;
}

let mockMollieGetPayment: (id: string) => Promise<{ status: string; metadata: Record<string, unknown> }>;
let mockMollieCreatePayment: (payload: Record<string, unknown>) => Promise<{ id: string; _links: { checkout?: { href: string } } }>;

mock.module('../src/services/mollie.service.js', () => ({
    getMollieClient: () => ({
        payments: {
            get: (id: string) => mockMollieGetPayment(id),
            create: (payload: Record<string, unknown>) => mockMollieCreatePayment(payload),
        },
    }),
    MollieService: {
        getPayment: (id: string) => mockMollieGetPayment(id),
    },
}));

mock.module('@salvemundi/logging', () => ({
    createServiceLogger: () => ({
        info: async () => undefined,
        warn: async () => undefined,
        error: async () => undefined,
        logEvent: async () => undefined,
    }),
    getCorrelationId: () => undefined,
    resolveCorrelationId: (raw?: string | null) => raw ?? 'test-correlation-id',
    withCorrelationHeader: (headers?: Record<string, string>) => ({
        ...(headers ?? {}),
        'x-correlation-id': 'test-correlation-id',
    }),
}));

const { calculateTripPaymentAmount, roundNonNegativeCents, default: tripRoutes } = await import(
    '../src/routes/trip.routes.js'
);
const { default: paymentsRoutes } = await import('../src/routes/payments.routes.js');
const { PaymentService } = await import('../src/services/payment.service.js');

function createInMemoryFinanceHarness() {
    const transactions = new Map<string, MockTransaction>();
    const trips = new Map<number, MockTrip>();
    const tripSignups = new Map<number, MockTripSignup>();
    const signupActivities: Array<{
        id: number;
        trip_signup_id: number;
        selected_options: unknown;
        trip_activity_id: { id: number; price: number; name: string; options: unknown } | null;
    }> = [];
    const redisEvents: Array<Record<string, unknown>> = [];
    const tripSignupUpdates: Array<{ id: number; values: Record<string, unknown> }> = [];
    let txUpdateCount = 0;

    const fakeDb = {
        select: () => ({
            from: (table: unknown) => {
                const builder = {
                    leftJoin: () => builder,
                    where: () => {
                        let rows: unknown[] = [];
                        if (table === schema.trips) {
                            rows = Array.from(trips.values());
                        } else if (table === schema.trip_signups) {
                            rows = Array.from(tripSignups.values());
                        } else if (table === schema.trip_signup_activities) {
                            rows = signupActivities;
                        } else if (table === schema.transactions) {
                            rows = Array.from(transactions.values());
                        }
                        return Object.assign(Promise.resolve(rows), {
                            limit: async (n: number) => rows.slice(0, n),
                        });
                    },
                };
                return builder;
            },
        }),
        insert: (table: unknown) => ({
            values: (vals: Record<string, unknown>) => {
                if (table === schema.transactions && typeof vals.mollie_id === 'string') {
                    transactions.set(vals.mollie_id, {
                        id: transactions.size + 1,
                        mollie_id: vals.mollie_id,
                        payment_status: String(vals.payment_status ?? 'open'),
                        approval_status: 'approved',
                        user_id: (vals.user_id as string | null) ?? null,
                        email: (vals.email as string | null) ?? null,
                        first_name: (vals.first_name as string | null) ?? null,
                        last_name: (vals.last_name as string | null) ?? null,
                        product_type: (vals.product_type as string | null) ?? null,
                        coupon_code: null,
                        product_name: (vals.product_name as string | null) ?? null,
                        amount: typeof vals.amount === 'number' ? vals.amount : null,
                        registration: null,
                        pub_crawl_signup: null,
                        trip_signup: typeof vals.trip_signup === 'number' ? vals.trip_signup : null,
                        webshop_preorder: null,
                        access_token: (vals.access_token as string | null) ?? null,
                    });
                }
                return Object.assign(Promise.resolve({ count: 1 }), {
                    returning: async () => [{ id: transactions.size }],
                });
            },
        }),
        update: (table: unknown) => ({
            set: (values: Record<string, unknown>) => ({
                where: () => {
                    const exec = () => {
                        if (table === schema.transactions) {
                            const tx = Array.from(transactions.values())[0];
                            if (!tx) return [];
                            // Simulate Postgres atomic conditional UPDATE:
                            // for paid transition, only win if payment_status !== 'paid'.
                            if (values.payment_status === 'paid') {
                                if (tx.payment_status === 'paid') {
                                    return [];
                                }
                                tx.payment_status = 'paid';
                                txUpdateCount++;
                                return [{ ...tx }];
                            }
                            Object.assign(tx, values);
                            return [{ ...tx }];
                        }
                        if (table === schema.trip_signups) {
                            const signup = Array.from(tripSignups.values())[0];
                            if (signup) {
                                Object.assign(signup, values);
                                tripSignupUpdates.push({ id: signup.id, values });
                            }
                            return [];
                        }
                        return [];
                    };

                    const updated = exec();
                    return Object.assign(Promise.resolve({ count: updated.length }), {
                        returning: async () => updated,
                    });
                },
            }),
        }),
        execute: async () => ({ count: 1 }),
    };

    const fakeRedis = {
        xadd: async (...args: unknown[]) => {
            const payloadIdx = args.indexOf('payload');
            if (payloadIdx !== -1 && typeof args[payloadIdx + 1] === 'string') {
                redisEvents.push(JSON.parse(args[payloadIdx + 1] as string) as Record<string, unknown>);
            }
            return '1-0';
        },
        lpush: async () => 1,
        rpush: async () => 1,
    };

    return {
        transactions,
        trips,
        tripSignups,
        signupActivities,
        redisEvents,
        tripSignupUpdates,
        getTxUpdateCount: () => txUpdateCount,
        fakeDb,
        fakeRedis,
    };
}

describe('Trip pricing & registration status resolution', () => {
    it('calculates deposit, final (with deposit paid), and full payment (without deposit paid) accurately', () => {
        const activities = [
            {
                selected_options: { optA: true, optB: false },
                trip_activity_id: {
                    price: 25.1,
                    options: [
                        { id: 'optA', price: 10.2 },
                        { id: 'optB', price: 99 },
                    ],
                },
            },
        ];

        const deposit = calculateTripPaymentAmount({
            tripName: 'Japan 2027',
            basePrice: 500,
            crewDiscount: 50,
            depositAmount: 150,
            role: 'participant',
            depositPaid: false,
            paymentType: 'deposit',
            signupActivities: activities,
        });
        expect(deposit.amount).toBe(150);
        expect(deposit.resolvedPaymentType).toBe('deposit');
        expect(deposit.paymentLabel).toBe('Aanbetaling');

        const finalWithDeposit = calculateTripPaymentAmount({
            tripName: 'Japan 2027',
            basePrice: 500,
            crewDiscount: 50,
            depositAmount: 150,
            role: 'participant',
            depositPaid: true,
            paymentType: 'final',
            signupActivities: activities,
        });
        expect(finalWithDeposit.totalPrice).toBe(535.3);
        expect(finalWithDeposit.amount).toBe(385.3);
        expect(finalWithDeposit.resolvedPaymentType).toBe('final');
        expect(finalWithDeposit.paymentLabel).toBe('Restbetaling');

        const finalWithoutDeposit = calculateTripPaymentAmount({
            tripName: 'Japan 2027',
            basePrice: 500,
            crewDiscount: 50,
            depositAmount: 150,
            role: 'participant',
            depositPaid: false,
            paymentType: 'final',
            signupActivities: activities,
        });
        expect(finalWithoutDeposit.amount).toBe(535.3);
        expect(finalWithoutDeposit.resolvedPaymentType).toBe('full');
        expect(finalWithoutDeposit.paymentLabel).toBe('Volledige betaling (incl. aanbetaling)');
    });

    it('clamps negative calculated prices to 0 without -0 or float artifacts', () => {
        expect(Object.is(roundNonNegativeCents(-0), 0)).toBe(true);
        expect(roundNonNegativeCents(-42.5)).toBe(0);
        expect(roundNonNegativeCents(0.1 + 0.2)).toBe(0.3);

        const clamped = calculateTripPaymentAmount({
            tripName: 'Budgetreis',
            basePrice: 100,
            crewDiscount: 250,
            depositAmount: 50,
            role: 'crew',
            depositPaid: false,
            paymentType: 'final',
            signupActivities: [],
        });
        expect(clamped.totalPrice).toBe(0);
        expect(clamped.amount).toBe(0);
    });

    it('resolveRegistrationStatusUpdate sets both deposit_paid and full_payment_paid for full trip payment', () => {
        const fullRes = resolveRegistrationStatusUpdate({
            registrationType: 'trip_signup',
            targetStatus: 'paid',
            paymentType: 'full',
            nowIso: '2027-01-01T12:00:00.000Z',
        });
        expect(fullRes.action).toBe('update');
        expect(fullRes.updateData?.deposit_paid).toBe(true);
        expect(fullRes.updateData?.full_payment_paid).toBe(true);
        expect(fullRes.updateData?.deposit_paid_at).toBe('2027-01-01T12:00:00.000Z');
        expect(fullRes.updateData?.full_payment_paid_at).toBe('2027-01-01T12:00:00.000Z');

        const finalRes = resolveRegistrationStatusUpdate({
            registrationType: 'trip_signup',
            targetStatus: 'paid',
            paymentType: 'final',
            nowIso: '2027-01-01T12:00:00.000Z',
        });
        expect(finalRes.updateData?.full_payment_paid).toBe(true);
        expect(finalRes.updateData?.deposit_paid).toBeUndefined();
    });
});

describe('PaymentService.finalizePayment atomic idempotency', () => {
    it('publishes exactly 1 PAYMENT_SUCCESS event under concurrent finalizePayment calls', async () => {
        const harness = createInMemoryFinanceHarness();
        harness.transactions.set('tr_atomic_1', {
            id: 1,
            mollie_id: 'tr_atomic_1',
            payment_status: 'open',
            approval_status: 'approved',
            user_id: null,
            email: 'reiziger@salvemundi.nl',
            first_name: 'Sam',
            last_name: 'Reiziger',
            product_type: 'Reis',
            coupon_code: null,
            product_name: 'Volledige betaling (incl. aanbetaling): Japan 2027',
            amount: 535.3,
            registration: null,
            pub_crawl_signup: null,
            trip_signup: 77,
            webshop_preorder: null,
            access_token: 'tx-token-1',
        });
        harness.tripSignups.set(77, {
            id: 77,
            trip_id: 10,
            first_name: 'Sam',
            last_name: 'Reiziger',
            email: 'reiziger@salvemundi.nl',
            status: 'confirmed',
            role: 'participant',
            deposit_paid: false,
            full_payment_paid: false,
            deposit_email_sent: false,
            final_email_sent: false,
            access_token: 'signup-token-77',
            directus_relations: null,
        });

        const fakeFastify = {
            db: harness.fakeDb,
            redis: harness.fakeRedis,
            log: {
                info: () => undefined,
                warn: () => undefined,
                error: () => undefined,
            },
        } as unknown as FastifyInstance;

        const metadata = {
            registrationId: 77,
            registrationType: 'trip_signup',
            paymentType: 'full',
            email: 'reiziger@salvemundi.nl',
        };

        await Promise.all([
            PaymentService.finalizePayment(fakeFastify, 'tr_atomic_1', 'paid', metadata, 'tx-token-1'),
            PaymentService.finalizePayment(fakeFastify, 'tr_atomic_1', 'paid', metadata, 'tx-token-1'),
        ]);

        expect(harness.getTxUpdateCount()).toBe(1);
        expect(harness.redisEvents).toHaveLength(1);
        const parsed = PaymentSuccessEventSchema.parse(harness.redisEvents[0]);
        expect(parsed.registrationType).toBe('trip_signup');
        expect(parsed.paymentType).toBe('full');
        expect(harness.tripSignups.get(77)?.deposit_paid).toBe(true);
        expect(harness.tripSignups.get(77)?.full_payment_paid).toBe(true);
    });
});

describe('tripRoutes & paymentsRoutes HTTP hardening', () => {
    const prevEnv: Record<string, string | undefined> = {};
    const origFetch = globalThis.fetch;
    let app: FastifyInstance;
    let harness: ReturnType<typeof createInMemoryFinanceHarness>;

    beforeEach(async () => {
        for (const key of ['INTERNAL_SERVICE_TOKEN', 'PUBLIC_URL', 'MAIL_SERVICE_URL']) {
            prevEnv[key] = process.env[key];
        }
        process.env.INTERNAL_SERVICE_TOKEN = 'test-secret-token';
        process.env.PUBLIC_URL = 'https://acc.salvemundi.nl';
        process.env.MAIL_SERVICE_URL = 'http://mail-service.internal';

        mockMollieGetPayment = async () => ({
            status: 'paid',
            metadata: {
                registrationId: 42,
                registrationType: 'trip_signup',
                paymentType: 'deposit',
                email: 'alice@salvemundi.nl',
            },
        });
        mockMollieCreatePayment = async () => ({
            id: 'tr_created_1',
            _links: { checkout: { href: 'https://mollie.test/checkout/1' } },
        });

        harness = createInMemoryFinanceHarness();
        harness.trips.set(10, {
            id: 10,
            name: 'Japan 2027',
            base_price: 500,
            crew_discount: 50,
            deposit_amount: 150,
            allow_deposit_payments: true,
            allow_final_payments: true,
        });
        harness.tripSignups.set(42, {
            id: 42,
            trip_id: 10,
            first_name: 'Alice',
            last_name: 'Tester',
            email: 'alice@salvemundi.nl',
            status: 'confirmed',
            role: 'participant',
            deposit_paid: false,
            full_payment_paid: false,
            deposit_email_sent: false,
            final_email_sent: false,
            access_token: 'signup-token-42',
            directus_relations: null,
        });

        app = Fastify();
        app.decorate('db', harness.fakeDb as unknown as FastifyInstance['db']);
        app.decorate('redis', harness.fakeRedis as unknown as FastifyInstance['redis']);
        await app.register(tripRoutes);
        await app.register(paymentsRoutes);
        await app.ready();
    });

    afterEach(async () => {
        globalThis.fetch = origFetch;
        await app.close();
        for (const [key, val] of Object.entries(prevEnv)) {
            if (val === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = val;
            }
        }
    });

    const authHeaders = { authorization: 'Bearer test-secret-token' };

    it('rejects trip_id mismatch, cancelled crew, already-paid deposit/final, and missing PUBLIC_URL', async () => {
        // Mismatch trip_id
        const mismatch = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 999, paymentType: 'deposit', isConfirmedByUser: true },
        });
        expect(mismatch.statusCode).toBe(400);

        // Cancelled crew still blocked
        const signup = harness.tripSignups.get(42);
        if (signup) {
            signup.role = 'crew';
            signup.status = 'cancelled';
        }
        const cancelledCrew = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 10, paymentType: 'deposit', isConfirmedByUser: true },
        });
        expect(cancelledCrew.statusCode).toBe(403);

        // Deposit already paid
        if (signup) {
            signup.status = 'confirmed';
            signup.deposit_paid = true;
        }
        const dupDeposit = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 10, paymentType: 'deposit', isConfirmedByUser: true },
        });
        expect(dupDeposit.statusCode).toBe(400);

        // Full payment already paid
        if (signup) {
            signup.full_payment_paid = true;
        }
        const dupFinal = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 10, paymentType: 'final', isConfirmedByUser: true },
        });
        expect(dupFinal.statusCode).toBe(400);

        // Missing PUBLIC_URL fails safely with 500
        delete process.env.PUBLIC_URL;
        const missingUrl = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 10, paymentType: 'final', isConfirmedByUser: false },
        });
        expect(missingUrl.statusCode).toBe(500);
    });

    it('does not set *_email_sent when mail-service returns HTTP 500', async () => {
        globalThis.fetch = (async () => new Response('mail error', { status: 500 })) as unknown as typeof fetch;

        const res = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 10, paymentType: 'deposit', isConfirmedByUser: false },
        });
        expect(res.statusCode).toBe(502);
        expect(harness.tripSignups.get(42)?.deposit_email_sent).toBe(false);
    });

    it('creates full Mollie payment when final is requested without prior deposit', async () => {
        let capturedMolliePayload: Record<string, unknown> | null = null;
        mockMollieCreatePayment = async (payload) => {
            capturedMolliePayload = payload;
            return { id: 'tr_full_1', _links: { checkout: { href: 'https://mollie.test/full' } } };
        };

        const res = await app.inject({
            method: 'POST',
            url: '/trip-payment-request',
            headers: authHeaders,
            payload: { signupId: 42, tripId: 10, paymentType: 'final', isConfirmedByUser: true },
        });
        expect(res.statusCode).toBe(200);
        expect(capturedMolliePayload).not.toBeNull();
        const mollieReq = capturedMolliePayload as unknown as {
            amount: { value: string };
            redirectUrl: string;
            metadata: { paymentType: string };
        };
        expect(mollieReq.amount.value).toBe('500.00');
        expect(mollieReq.metadata.paymentType).toBe('full');
        expect(mollieReq.redirectUrl).toContain('https://acc.salvemundi.nl/reis/bevestiging?id=42&t=signup-token-42');
        expect(mollieReq.redirectUrl).not.toContain('t=null');
    });

    it('/approve returns clean 404 for unknown tx and publishes valid PaymentSuccessEventSchema for Reis', async () => {
        const notFound = await app.inject({
            method: 'POST',
            url: '/approve',
            headers: authHeaders,
            payload: { mollieId: 'tr_unknown_404' },
        });
        expect(notFound.statusCode).toBe(404);

        harness.transactions.set('tr_reis_paid', {
            id: 9,
            mollie_id: 'tr_reis_paid',
            payment_status: 'paid',
            approval_status: 'pending',
            user_id: null,
            email: 'alice@salvemundi.nl',
            first_name: 'Alice',
            last_name: 'Tester',
            product_type: 'Reis',
            coupon_code: null,
            product_name: 'Aanbetaling: Japan 2027',
            amount: 150,
            registration: null,
            pub_crawl_signup: null,
            trip_signup: 42,
            webshop_preorder: null,
            access_token: 'tx-tok-9',
        });

        const approved = await app.inject({
            method: 'POST',
            url: '/approve',
            headers: authHeaders,
            payload: { mollieId: 'tr_reis_paid' },
        });
        expect(approved.statusCode).toBe(200);
        expect(harness.redisEvents).toHaveLength(1);
        const event = PaymentSuccessEventSchema.parse(harness.redisEvents[0]);
        expect(event.registrationType).toBe('trip_signup');
        expect(event.paymentType).toBe('deposit');
    });
});
