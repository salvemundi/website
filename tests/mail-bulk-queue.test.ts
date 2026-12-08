import { describe, expect, it } from 'bun:test';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { default: mailRoutes } = await import('../apps/services/mail-service/src/routes/mail.routes');
const { MailWorkerService } = await import('../apps/services/mail-service/src/services/mail-worker');

type FakeRedis = Parameters<typeof MailWorkerService.queueMails>[0];
type FakeFastify = Parameters<typeof mailRoutes>[0];

type RouteHandler = (
    request: { body: unknown; headers: Record<string, string> },
    reply: { status: (code: number) => { send: (payload: unknown) => { statusCode: number; body: unknown } } }
) => Promise<{ statusCode: number; body: unknown }>;

describe('Bulk mail async 202 queueing', () => {
    it('batches all recipients in a single Redis ZADD call via queueMails', async () => {
        const zaddCalls: Array<{ key: string; args: unknown[] }> = [];
        const fakeRedis = {
            async zadd(key: string, ...args: unknown[]) {
                zaddCalls.push({ key, args });
                return args.length / 2;
            },
        } as unknown as FakeRedis;

        const count = await MailWorkerService.queueMails(fakeRedis, [
            { to: 'a@example.com', templateId: 'event-announcement', data: { subject: 'Test' } },
            { to: 'b@example.com', templateId: 'event-announcement', data: { subject: 'Test' } },
        ]);

        expect(count).toBe(2);
        expect(zaddCalls.length).toBe(1);
        expect(zaddCalls[0]?.key).toBe('mail_queue');
        expect(zaddCalls[0]?.args.length).toBe(4);
    });

    it('POST /send-bulk returns 202 Accepted with queuedCount and enqueues asynchronously', async () => {
        const zaddCalls: Array<{ key: string; args: unknown[] }> = [];
        const routes = new Map<string, RouteHandler>();

        const fakeFastify = {
            redis: {
                async zadd(key: string, ...args: unknown[]) {
                    zaddCalls.push({ key, args });
                    return args.length / 2;
                },
            } as unknown as FakeRedis,
            log: {
                error: () => undefined,
            },
            post(path: string, _opts: unknown, handler: RouteHandler) {
                routes.set(path, handler);
            },
        } as unknown as FakeFastify;

        await mailRoutes(fakeFastify);

        const handler = routes.get('/send-bulk');
        expect(handler).toBeDefined();

        let statusCode = 200;
        const reply = {
            status(code: number) {
                statusCode = code;
                return {
                    send(payload: unknown) {
                        return { statusCode, body: payload };
                    },
                };
            },
        };

        const result = await handler!(
            {
                headers: {},
                body: {
                    to: [
                        { email: 'alice@example.com', name: 'Alice Jansen' },
                        { email: 'bob@example.com', name: 'Bob de Vries' },
                        { email: 'carol@example.com', name: 'Carol Bakker' },
                    ],
                    subject: 'Kerst met Salve Mundi',
                    template: 'event-announcement',
                    data: { message: 'Tot vanavond!', eventId: 1151 },
                },
            },
            reply
        );

        expect(result.statusCode).toBe(202);
        const body = result.body as { success: boolean; queuedCount: number; message: string };
        expect(body.success).toBe(true);
        expect(body.queuedCount).toBe(3);
        expect(zaddCalls.length).toBe(1);
        expect(zaddCalls[0]?.args.length).toBe(6);
    });
});
