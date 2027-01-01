import { beforeEach, describe, expect, it, mock } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';
import type { Redis } from 'ioredis';
import { SUBJECT_MAP, resolveEmailSubject } from '../src/services/subjects.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let queueMailCalls: Array<{ to: string; templateId: string; data: Record<string, unknown> }> = [];
let shouldFailQueueMail = false;

mock.module('../src/utils/logger.js', () => ({
    safeConsoleLog: () => undefined,
    safeConsoleError: () => undefined,
    mailLogger: {
        info: async () => undefined,
        warn: async () => undefined,
        error: async () => undefined,
        logInfo: () => undefined,
    },
}));

mock.module('../src/services/db.js', () => ({
    db: {
        select: () => ({
            from: () => {
                const builder = {
                    leftJoin: () => builder,
                    where: () => ({
                        limit: async () => [],
                    }),
                };
                return builder;
            },
        }),
    },
    schema: {
        directus_users: { id: 'id', email: 'email' },
        trip_signups: {
            id: 'id',
            trip_id: 'trip_id',
            first_name: 'first_name',
            access_token: 'access_token',
            deposit_paid: 'deposit_paid',
            full_payment_paid: 'full_payment_paid',
        },
        trips: { id: 'id', name: 'name' },
    },
    eq: () => ({}),
}));

mock.module('../src/services/mail-worker.js', () => ({
    MailWorkerService: {
        queueMail: async (_redis: Redis, to: string, templateId: string, data: Record<string, unknown>) => {
            if (shouldFailQueueMail) {
                throw new Error('Redis queue temporarily unavailable');
            }
            queueMailCalls.push({ to, templateId, data });
        },
    },
}));

const { EventListenerService } = await import('../src/services/event-listener.js');

function createFakeRedis() {
    const kv = new Map<string, string>();
    const ackedIds: string[] = [];
    const pending = new Map<string, string[]>();
    const xautoclaimCalls: Array<{ minIdleMs: number; start: string }> = [];

    const redis = {
        set: async (key: string, value: string, ...args: unknown[]) => {
            const isNx = args.includes('NX');
            if (isNx && kv.has(key)) {
                return null;
            }
            kv.set(key, value);
            return 'OK';
        },
        del: async (key: string) => (kv.delete(key) ? 1 : 0),
        xack: async (_stream: string, _group: string, id: string) => {
            ackedIds.push(id);
            pending.delete(id);
            return 1;
        },
        xautoclaim: async (
            _stream: string,
            _group: string,
            _consumer: string,
            minIdleMs: number,
            start: string
        ) => {
            xautoclaimCalls.push({ minIdleMs, start });
            return ['0-0', Array.from(pending.entries()), []];
        },
    } as unknown as Redis;

    return { redis, kv, ackedIds, pending, xautoclaimCalls };
}

function renderRealTemplate(templateName: string, data: Record<string, unknown>): string {
    const templatesDir = path.join(__dirname, '../src/templates');
    Handlebars.registerHelper('eq', (a: unknown, b: unknown) => a === b);
    Handlebars.registerHelper('neq', (a: unknown, b: unknown) => a !== b);
    const layoutSrc = fs.readFileSync(path.join(templatesDir, 'layout.hbs'), 'utf-8');
    Handlebars.registerPartial('layout', layoutSrc);
    const tplSrc = fs.readFileSync(path.join(templatesDir, `${templateName}.hbs`), 'utf-8');
    return Handlebars.compile(tplSrc)(data);
}

describe('mail-service subjects and Handlebars templates for Reis', () => {
    it('SUBJECT_MAP provides Dutch subjects for all reis templates', () => {
        const requiredTemplates = [
            'trip-signup',
            'trip-payment-request',
            'trip_status_update',
            'trip_grouping',
            'trip-announcement',
            'payment_confirmed',
        ];
        for (const tpl of requiredTemplates) {
            expect(SUBJECT_MAP.has(tpl)).toBe(true);
            const resolved = resolveEmailSubject(tpl);
            expect(resolved.startsWith('Salve Mundi - ')).toBe(true);
            expect(resolved).not.toContain(tpl);
        }
    });

    it('renders trip-signup.hbs without empty placeholders or hardcoded salvemundi.nl links', () => {
        const html = renderRealTemplate('trip-signup', {
            firstName: 'Lotte',
            status: 'registered',
            statusDisplay: 'Geregistreerd (Beoordeling)',
            eventName: 'Wintersport 2027',
            registrationId: 123,
            dashboardUrl: 'https://acc.salvemundi.nl/reis',
            confirmationUrl: 'https://acc.salvemundi.nl/reis/bevestiging?id=123&t=tok123',
        });

        expect(html).toContain('Beste Lotte,');
        expect(html).toContain('Trip: Wintersport 2027');
        expect(html).toContain('Registratie ID: 123');
        expect(html).toContain('https://acc.salvemundi.nl/reis/bevestiging?id&#x3D;123&amp;t&#x3D;tok123');
        expect(html).toContain('https://acc.salvemundi.nl/reis');
        expect(html).not.toContain('https://salvemundi.nl/reis');
    });

    it('renders payment_confirmed.hbs with distinct copy for deposit, final, and full payments and dynamic URL', () => {
        const base = {
            firstName: 'Lotte',
            registrationType: 'trip_signup',
            eventName: 'Japan 2027',
            paymentId: 'tr_123',
            registrationId: 42,
            confirmationUrl: 'https://acc.salvemundi.nl/reis/bevestiging?id=42&t=tok42',
            dashboardUrl: 'https://acc.salvemundi.nl/reis',
        };

        const depositHtml = renderRealTemplate('payment_confirmed', { ...base, paymentType: 'deposit' });
        expect(depositHtml).toContain('aanbetaling');
        expect(depositHtml).toContain('https://acc.salvemundi.nl/reis/bevestiging?id&#x3D;42&amp;t&#x3D;tok42');
        expect(depositHtml).not.toContain('https://salvemundi.nl/reis');

        const finalHtml = renderRealTemplate('payment_confirmed', { ...base, paymentType: 'final' });
        expect(finalHtml).toContain('restbetaling');
        expect(finalHtml).toContain('volledig betaald');

        const fullHtml = renderRealTemplate('payment_confirmed', { ...base, paymentType: 'full' });
        expect(fullHtml).toContain('volledige betaling (incl. aanbetaling)');
        expect(fullHtml).toContain('in één keer volledig betaald');
    });
});

describe('EventListenerService reliability & idempotency', () => {
    beforeEach(() => {
        queueMailCalls = [];
        shouldFailQueueMail = false;
        process.env.PUBLIC_URL = 'https://acc.salvemundi.nl';
    });

    it('does not xack on transient handler/queueMail failure and succeeds on retry', async () => {
        const { redis, ackedIds } = createFakeRedis();
        const validPayload = JSON.stringify({
            event: 'PAYMENT_SUCCESS',
            paymentId: 'tr_retry_1',
            email: 'lotte@salvemundi.nl',
            registrationId: 42,
            registrationType: 'trip_signup',
            paymentType: 'deposit',
            firstName: 'Lotte',
            accessToken: 'tok_retry',
            timestamp: new Date().toISOString(),
        });

        shouldFailQueueMail = true;
        const firstAttempt = await EventListenerService.processStreamMessage(redis, '100-0', ['payload', validPayload]);
        expect(firstAttempt.acked).toBe(false);
        expect(firstAttempt.reason).toBe('retryable_error');
        expect(ackedIds).toHaveLength(0);

        shouldFailQueueMail = false;
        const retryAttempt = await EventListenerService.processStreamMessage(redis, '100-0', ['payload', validPayload]);
        expect(retryAttempt.acked).toBe(true);
        expect(retryAttempt.reason).toBe('processed');
        expect(ackedIds).toEqual(['100-0']);
        expect(queueMailCalls).toHaveLength(1);
    });

    it('deduplicates repeated identical events so queueMail is only invoked once', async () => {
        const { redis, ackedIds } = createFakeRedis();
        const validPayload = JSON.stringify({
            event: 'PAYMENT_SUCCESS',
            paymentId: 'tr_dedup_1',
            email: 'lotte@salvemundi.nl',
            registrationId: 42,
            registrationType: 'trip_signup',
            paymentType: 'full',
            firstName: 'Lotte',
            accessToken: 'tok_dedup',
            timestamp: new Date().toISOString(),
        });

        const first = await EventListenerService.processStreamMessage(redis, '200-0', ['payload', validPayload]);
        const second = await EventListenerService.processStreamMessage(redis, '201-0', ['payload', validPayload]);

        expect(first.reason).toBe('processed');
        expect(second.reason).toBe('duplicate');
        expect(ackedIds).toEqual(['200-0', '201-0']);
        expect(queueMailCalls).toHaveLength(1);
    });

    it('acks permanent invalid JSON or Zod schema errors without queuing mail', async () => {
        const { redis, ackedIds } = createFakeRedis();

        const badJson = await EventListenerService.processStreamMessage(redis, '300-0', ['payload', '{broken']);
        expect(badJson.acked).toBe(true);
        expect(badJson.reason).toBe('invalid_payload');

        const badSchema = await EventListenerService.processStreamMessage(redis, '301-0', [
            'payload',
            JSON.stringify({ event: 'PAYMENT_SUCCESS', paymentId: 'tr_bad', email: 'not-an-email', timestamp: 'now' }),
        ]);
        expect(badSchema.acked).toBe(true);
        expect(badSchema.reason).toBe('invalid_payload');
        expect(ackedIds).toEqual(['300-0', '301-0']);
        expect(queueMailCalls).toHaveLength(0);
    });

    it('reclaims unacked pending message via XAUTOCLAIM, queues mail, and xacks on retry success', async () => {
        const { redis, kv, ackedIds, pending, xautoclaimCalls } = createFakeRedis();
        const validPayload = JSON.stringify({
            event: 'PAYMENT_SUCCESS',
            paymentId: 'tr_pel_retry_1',
            email: 'lotte@salvemundi.nl',
            registrationId: 42,
            registrationType: 'trip_signup',
            paymentType: 'full',
            firstName: 'Lotte',
            accessToken: 'tok_pel_1',
            timestamp: new Date().toISOString(),
        });
        const fields = ['payload', validPayload];
        pending.set('400-0', fields);

        shouldFailQueueMail = true;
        const failed = await EventListenerService.processStreamMessage(redis, '400-0', fields);
        expect(failed.acked).toBe(false);
        expect(failed.reason).toBe('retryable_error');
        expect(ackedIds).toHaveLength(0);
        expect(pending.has('400-0')).toBe(true);
        expect(kv.size).toBe(0);

        shouldFailQueueMail = false;
        const reclaimedCount = await EventListenerService.reclaimPendingMessages(redis, 30_000, 10);
        expect(reclaimedCount).toBe(1);
        expect(xautoclaimCalls).toHaveLength(1);
        expect(ackedIds).toEqual(['400-0']);
        expect(pending.size).toBe(0);
        expect(queueMailCalls).toHaveLength(1);
        expect(queueMailCalls[0]?.to).toBe('lotte@salvemundi.nl');
        expect(queueMailCalls[0]?.templateId).toBe('payment_confirmed');
        expect(queueMailCalls[0]?.data.paymentType).toBe('full');
    });

    it('keeps message unacked and releases dedupKey on persistent failure, and handles empty PEL cleanly', async () => {
        const { redis, kv, ackedIds, pending } = createFakeRedis();
        const validPayload = JSON.stringify({
            event: 'PAYMENT_SUCCESS',
            paymentId: 'tr_pel_fail_1',
            email: 'lotte@salvemundi.nl',
            registrationId: 42,
            registrationType: 'trip_signup',
            paymentType: 'deposit',
            firstName: 'Lotte',
            accessToken: 'tok_pel_2',
            timestamp: new Date().toISOString(),
        });
        pending.set('401-0', ['payload', validPayload]);

        shouldFailQueueMail = true;
        const failedReclaim = await EventListenerService.reclaimPendingMessages(redis, 30_000, 10);
        expect(failedReclaim).toBe(1);
        expect(ackedIds).toHaveLength(0);
        expect(pending.has('401-0')).toBe(true);
        expect(kv.size).toBe(0);
        expect(queueMailCalls).toHaveLength(0);

        const emptyHarness = createFakeRedis();
        const emptyCount = await EventListenerService.reclaimPendingMessages(emptyHarness.redis, 30_000, 10);
        expect(emptyCount).toBe(0);
        expect(emptyHarness.ackedIds).toHaveLength(0);
        expect(queueMailCalls).toHaveLength(0);
    });
});
