import { mailLogger, safeConsoleError, safeConsoleLog } from '../utils/logger.js';
import { runWithCorrelationId } from '@salvemundi/logging';
import { type Redis } from 'ioredis';
import { ZodError } from 'zod';
import { ActivitySignupEventSchema, PaymentSuccessEventSchema } from '@salvemundi/validations';
import { EventHandlers } from './event-handlers.js';

export interface ProcessStreamMessageResult {
    acked: boolean;
    reason: 'processed' | 'duplicate' | 'ignored_event' | 'missing_payload' | 'invalid_payload' | 'retryable_error';
}

export class EventListenerService {
    private static readonly STREAM_KEY = 'v7:events';
    private static readonly GROUP_NAME = 'mail-service-group';
    private static readonly CONSUMER_NAME = 'mail-consumer-1';
    private static readonly DEDUP_TTL_SECONDS = 24 * 60 * 60;
    private static readonly PEL_MIN_IDLE_MS = 30_000;
    private static readonly PEL_RECLAIM_COUNT = 10;
    private static readonly PEL_RECLAIM_INTERVAL_MS = 30_000;
    private static shouldStop = false;

    static async start(redis: Redis) {
        safeConsoleLog('event-listener.service.ts][start]', 'Starting Redis Stream listener...');

        try {
            await redis.xgroup('CREATE', this.STREAM_KEY, this.GROUP_NAME, '0', 'MKSTREAM');
        } catch (error: unknown) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            if (!typedError.message.includes('BUSYGROUP')) {
                safeConsoleError('[event-listener.ts][start] ', `Error creating consumer group: ${typedError.message}`);
            }
        }

        let lastReclaimAt = 0;
        try {
            await this.reclaimPendingMessages(redis, 0);
            lastReclaimAt = Date.now();
        } catch (error: unknown) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[event-listener.ts][start] ', `Startup PEL reclaim error: ${typedError.message}`);
        }

        while (!this.shouldStop) {
            try {
                if (Date.now() - lastReclaimAt >= this.PEL_RECLAIM_INTERVAL_MS) {
                    try {
                        await this.reclaimPendingMessages(redis, this.PEL_MIN_IDLE_MS);
                    } catch (reclaimError: unknown) {
                        const typedError =
                            reclaimError instanceof Error ? reclaimError : new Error(String(reclaimError));
                        safeConsoleError(
                            '[event-listener.ts][start] ',
                            `Periodic PEL reclaim error: ${typedError.message}`
                        );
                    }
                    lastReclaimAt = Date.now();
                }

                const response = (await redis.xreadgroup(
                    'GROUP',
                    this.GROUP_NAME,
                    this.CONSUMER_NAME,
                    'COUNT',
                    1,
                    'BLOCK',
                    5000,
                    'STREAMS',
                    this.STREAM_KEY,
                    '>'
                )) as [string, [string, string[]][]][] | null;

                if (response && response.length > 0) {
                    for (const [, messages] of response) {
                        for (const [id, fields] of messages) {
                            await this.processStreamMessage(redis, id, fields);
                        }
                    }
                }
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                safeConsoleError('[event-listener.ts][start] ', `Loop Error: ${typedError.message}`);
                await new Promise((resolve) => setTimeout(resolve, 5000));
            }
        }
    }

    static async reclaimPendingMessages(
        redis: Redis,
        minIdleMs: number = this.PEL_MIN_IDLE_MS,
        count: number = this.PEL_RECLAIM_COUNT
    ): Promise<number> {
        let processedCount = 0;
        let cursor = '0-0';

        do {
            const rawResult: unknown = await redis.xautoclaim(
                this.STREAM_KEY,
                this.GROUP_NAME,
                this.CONSUMER_NAME,
                minIdleMs,
                cursor,
                'COUNT',
                count
            );

            if (!Array.isArray(rawResult) || rawResult.length < 2) {
                break;
            }

            const [nextCursorRaw, rawEntries] = rawResult as [unknown, unknown];
            const nextCursor = typeof nextCursorRaw === 'string' ? nextCursorRaw : '0-0';
            const entries = Array.isArray(rawEntries) ? rawEntries : [];

            for (const entry of entries) {
                if (!Array.isArray(entry) || entry.length < 2) {
                    continue;
                }
                const [messageId, rawFields] = entry as [unknown, unknown];
                if (typeof messageId !== 'string' || !Array.isArray(rawFields)) {
                    continue;
                }
                const fields = rawFields.filter((item): item is string => typeof item === 'string');
                await this.processStreamMessage(redis, messageId, fields);
                processedCount++;
            }

            if (entries.length === 0 || nextCursor === '0-0' || nextCursor === cursor) {
                break;
            }
            cursor = nextCursor;
        } while (!this.shouldStop);

        return processedCount;
    }

    static async processStreamMessage(
        redis: Redis,
        id: string,
        fields: string[]
    ): Promise<ProcessStreamMessageResult> {
        const payloadIdx = fields.indexOf('payload');
        const rawPayloadStr = payloadIdx !== -1 ? fields[payloadIdx + 1] : undefined;

        if (!rawPayloadStr) {
            safeConsoleLog('event-listener.service.ts][processStreamMessage]', `Message ${id} missing payload`);
            await redis.xack(this.STREAM_KEY, this.GROUP_NAME, id);
            return { acked: true, reason: 'missing_payload' };
        }

        let parsedJson: unknown;
        try {
            parsedJson = JSON.parse(rawPayloadStr);
        } catch (error: unknown) {
            safeConsoleError('[event-listener.ts][processStreamMessage]', `Invalid JSON for message ${id}`);
            await mailLogger.error('mail.message.failed', error, {
                resourceType: 'redis_stream',
                resourceId: this.STREAM_KEY,
                resourceLabel: 'v7:events',
                metadata: { message_id: id, stage: 'json_parse', permanent: true },
            });
            await redis.xack(this.STREAM_KEY, this.GROUP_NAME, id);
            return { acked: true, reason: 'invalid_payload' };
        }

        const eventName =
            parsedJson && typeof parsedJson === 'object' && 'event' in parsedJson
                ? (parsedJson as { event?: unknown }).event
                : undefined;

        const incomingCorrelationId =
            parsedJson && typeof parsedJson === 'object' && 'correlationId' in parsedJson
                ? (parsedJson as { correlationId?: unknown }).correlationId
                : undefined;

        return runWithCorrelationId(
            typeof incomingCorrelationId === 'string' ? incomingCorrelationId : undefined,
            async () => {
                if (eventName !== 'PAYMENT_SUCCESS' && eventName !== 'ACTIVITY_SIGNUP_SUCCESS') {
                    await redis.xack(this.STREAM_KEY, this.GROUP_NAME, id);
                    return { acked: true, reason: 'ignored_event' as const };
                }

                let dedupKey: string;
                let domainMeta: Record<string, unknown>;
                try {
                    if (eventName === 'PAYMENT_SUCCESS') {
                        const validated = PaymentSuccessEventSchema.parse(parsedJson);
                        dedupKey = `mail:event-dedup:PAYMENT_SUCCESS:${validated.paymentId}`;
                        domainMeta = {
                            streamId: id,
                            event: eventName,
                            paymentId: validated.paymentId,
                            userId: validated.userId ?? null,
                            registrationId: validated.registrationId ?? null,
                        };
                    } else {
                        const validated = ActivitySignupEventSchema.parse(parsedJson);
                        dedupKey = `mail:event-dedup:ACTIVITY_SIGNUP_SUCCESS:${String(validated.signupId)}`;
                        domainMeta = {
                            streamId: id,
                            event: eventName,
                            signupId: validated.signupId,
                        };
                    }
                } catch (error: unknown) {
                    const issueCount = error instanceof ZodError ? error.issues.length : 1;
                    safeConsoleError(
                        '[event-listener.ts][processStreamMessage]',
                        `Permanent schema validation failure for ${eventName} message ${id} (${issueCount} issues)`
                    );
                    await mailLogger.error('mail.message.failed', error, {
                        resourceType: 'redis_stream',
                        resourceId: this.STREAM_KEY,
                        resourceLabel: 'v7:events',
                        metadata: { message_id: id, event: eventName, stage: 'schema_validation', permanent: true },
                    });
                    await redis.xack(this.STREAM_KEY, this.GROUP_NAME, id);
                    return { acked: true, reason: 'invalid_payload' as const };
                }

                const claimed = await redis.set(dedupKey, id, 'EX', this.DEDUP_TTL_SECONDS, 'NX');
                if (claimed !== 'OK') {
                    mailLogger.logInfo('[event-listener.ts][processStreamMessage] Duplicate event skipped via idempotency key', domainMeta);
                    await redis.xack(this.STREAM_KEY, this.GROUP_NAME, id);
                    return { acked: true, reason: 'duplicate' as const };
                }

                try {
                    mailLogger.logInfo('[event-listener.ts][processStreamMessage] Processing event', domainMeta);
                    if (eventName === 'PAYMENT_SUCCESS') {
                        await EventHandlers.handlePaymentSuccess(redis, parsedJson);
                    } else {
                        await EventHandlers.handleActivitySignup(redis, parsedJson);
                    }
                    await redis.xack(this.STREAM_KEY, this.GROUP_NAME, id);
                    return { acked: true, reason: 'processed' as const };
                } catch (error: unknown) {
                    await redis.del(dedupKey).catch(() => undefined);
                    const typedError = error instanceof Error ? error : new Error(String(error));
                    safeConsoleError('[event-listener.ts][processStreamMessage] ', `Transient error handling event ${id}: ${typedError.message}`);
                    await mailLogger.error('mail.message.failed', error, {
                        resourceType: 'redis_stream',
                        resourceId: this.STREAM_KEY,
                        resourceLabel: 'v7:events',
                        metadata: { message_id: id, event: eventName, stage: 'event_handler', retryable: true },
                    });
                    return { acked: false, reason: 'retryable_error' as const };
                }
            }
        );
    }

    static stop() {
        this.shouldStop = true;
    }
}
