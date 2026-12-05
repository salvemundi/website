import { type DatabaseClient } from '@salvemundi/logging';
import { financeLogger, getFinanceLogger, safeConsoleError } from '../utils/logger.js';
import { type Redis } from 'ioredis';
import { createDirectus, rest, staticToken, updateItem } from '@directus/sdk';
import { z } from 'zod';

const DirectusUpdateTaskSchema = z.object({
    collection: z.string(),
    id: z.union([z.string(), z.number()]),
    data: z.record(z.string(), z.unknown()),
    retries: z.number(),
    maxRetries: z.number()
});

type DirectusUpdateTask = z.infer<typeof DirectusUpdateTaskSchema>;

export class DirectusRetryService {
    private static readonly QUEUE_KEY = 'directus_update_retry_queue';
    private static readonly IDLE_POLL_MS = 15000;
    private static shouldStop = false;
    private static wakeResolver: (() => void) | null = null;

    private static wakeWorker() {
        if (this.wakeResolver) {
            const resolve = this.wakeResolver;
            this.wakeResolver = null;
            resolve();
        }
    }

    private static waitForNextPoll(ms: number): Promise<void> {
        return new Promise((resolve) => {
            const finish = () => {
                clearTimeout(timer);
                if (this.wakeResolver === finish) {
                    this.wakeResolver = null;
                }
                resolve();
            };
            const timer = setTimeout(finish, ms);
            this.wakeResolver = finish;
        });
    }

    private static getDirectusClient() {
        const directusUrl = process.env.DIRECTUS_SERVICE_URL || process.env.DIRECTUS_URL;
        const directusToken = process.env.DIRECTUS_STATIC_TOKEN;

        if (!directusUrl || !directusToken) {
            throw new Error('Directus configuration is missing');
        }

        return createDirectus(directusUrl)
            .with(staticToken(directusToken))
            .with(rest());
    }

    static async queueUpdate(redis: Redis, collection: string, id: string | number, data: object) {
        const task: DirectusUpdateTask = {
            collection,
            id,
            data: data as Record<string, unknown>,
            retries: 0,
            maxRetries: 15
        };

        await redis.zadd(this.QUEUE_KEY, Date.now(), JSON.stringify(task));
        this.wakeWorker();
        financeLogger.logInfo(`[directus-retry.service.ts][queueUpdate] Queued update for ${collection}/${id}`);
    }

    static async startWorker(redis: Redis, db?: DatabaseClient) {
        const retryLogger = getFinanceLogger(db);
        retryLogger.logInfo('[directus-retry.service.ts][startWorker] Starting Directus Update Worker Loop...');

        while (!this.shouldStop) {
            try {
                const now = Date.now();
                const taskStrings = await redis.zrangebyscore(this.QUEUE_KEY, 0, now);

                if (taskStrings.length === 0) {
                    await this.waitForNextPoll(this.IDLE_POLL_MS);
                    continue;
                }

                for (const taskStr of taskStrings) {
                    try {
                        const result = DirectusUpdateTaskSchema.safeParse(JSON.parse(taskStr));

                        if (!result.success) {
                            safeConsoleError('[directus-retry.service.ts][startWorker] ', `Corrupt queue entry detected, removing task: ${result.error.message}`);
                            await redis.zrem(this.QUEUE_KEY, taskStr);
                            await retryLogger.warn('finance.directus_retry.exhausted', {
                                error: result.error,
                                resourceType: 'directus_retry_queue',
                                resourceId: this.QUEUE_KEY,
                                resourceLabel: this.QUEUE_KEY,
                                metadata: { stage: 'schema_validation' }
                            });
                            continue;
                        }

                        const task = result.data;

                        try {
                            await this.processUpdate(task);
                            await redis.zrem(this.QUEUE_KEY, taskStr);
                            retryLogger.logInfo(`[directus-retry.service.ts][startWorker] Successfully processed update for ${task.collection}/${task.id}`);
                        } catch (error: unknown) {
                            const typedError = error instanceof Error ? error : new Error(String(error));
                            safeConsoleError('[directus-retry.service.ts][startWorker] ', `Failed attempt ${task.retries + 1} for ${task.collection}/${task.id}: ${typedError.message}`);
                            await redis.zrem(this.QUEUE_KEY, taskStr);

                            if (task.retries < task.maxRetries) {
                                task.retries++;
                                const backoffSec = Math.min(3600, 10 * Math.pow(2, task.retries - 1));
                                const nextAttempt = Date.now() + (backoffSec * 1000);

                                await redis.zadd(this.QUEUE_KEY, nextAttempt, JSON.stringify(task));
                            } else {
                                safeConsoleError('[directus-retry.service.ts][startWorker] ', `Max retries reached for ${task.collection}/${task.id}. Dropping task.`);
                                await retryLogger.error('finance.directus_retry.exhausted', typedError, {
                                    resourceType: task.collection,
                                    resourceId: String(task.id),
                                    resourceLabel: `${task.collection}/${task.id}`,
                                    metadata: {
                                        collection: task.collection,
                                        record_id: task.id,
                                        retries: task.retries,
                                        max_retries: task.maxRetries
                                    }
                                });
                            }
                        }
                    } catch (parseError: unknown) {
                        const typedParseError = parseError instanceof Error ? parseError : new Error(String(parseError));
                        safeConsoleError('[directus-retry.service.ts][startWorker] ', `Corrupt JSON detected, removing task: ${typedParseError.message}`);
                        await redis.zrem(this.QUEUE_KEY, taskStr);
                        await retryLogger.warn('finance.directus_retry.exhausted', {
                            error: typedParseError,
                            resourceType: 'directus_retry_queue',
                            resourceId: this.QUEUE_KEY,
                            resourceLabel: this.QUEUE_KEY,
                            metadata: { stage: 'json_parse' }
                        });
                    }
                }
                await new Promise(resolve => setTimeout(resolve, 1000));
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                safeConsoleError('[directus-retry.service.ts][startWorker] ', typedError);
                await new Promise(resolve => setTimeout(resolve, 5000));
            }
        }
    }

    static stopWorker() {
        this.shouldStop = true;
        this.wakeWorker();
    }

    private static async processUpdate(task: DirectusUpdateTask) {
        const directus = this.getDirectusClient();
        await directus.request(updateItem(task.collection as never, task.id as never, task.data as never));
    }
}
