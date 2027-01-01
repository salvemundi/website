import { safeConsoleError } from '../utils/logger.js';
import { db } from '@salvemundi/db';
import { createServiceLogger, getCorrelationId, runWithCorrelationId } from '@salvemundi/logging';
import { type Redis } from 'ioredis';
import { MailerService } from './mailer.js';
import { z } from 'zod';

const workerLogger = createServiceLogger('mail-service', { domain: 'mail' }, db);

const MailTaskSchema = z.object({
    to: z.string(),
    templateId: z.string(),
    data: z.record(z.string(), z.unknown()),
    correlationId: z.string().optional(),
    retries: z.number(),
    maxRetries: z.number()
});

type MailTask = z.infer<typeof MailTaskSchema>;

export class MailWorkerService {
    private static readonly QUEUE_KEY = 'mail_queue';
    private static shouldStop = false;

    private static isStopped(): boolean {
        return this.shouldStop;
    }

    private static extractMailMetadata(
        to: string,
        templateId: string,
        data: Record<string, unknown>,
        extra?: Record<string, unknown>
    ): Record<string, unknown> {
        const metadata: Record<string, unknown> = {
            emailadres: to,
            template_id: templateId,
            ...(Object.keys(data).length > 0 ? { task_data: data } : {}),
            ...(extra ?? {}),
        };

        if ('expiryDate' in data) {
            metadata.membership_expiry = data.expiryDate;
        }
        if ('daysLeft' in data) {
            metadata.days_left = data.daysLeft;
            const days = Number(data.daysLeft);
            if (days === 30) {
                metadata.milestone = '30 dagen tot verloop';
            } else if (days === 7) {
                metadata.milestone = '7 dagen tot verloop';
            } else if (days === 0) {
                metadata.milestone = 'verlopen (0 tot -14 dagen)';
            }
        }

        return metadata;
    }

    static async queueMails(
        redis: Redis,
        items: Array<{ to: string; templateId: string; data: Record<string, unknown> }>
    ): Promise<number> {
        if (items.length === 0) {
            return 0;
        }

        const score = Date.now();
        const activeCorrelationId = getCorrelationId();
        const zaddArgs: (number | string)[] = [];
        for (const item of items) {
            const task: MailTask = {
                to: item.to,
                templateId: item.templateId,
                data: item.data,
                ...(activeCorrelationId ? { correlationId: activeCorrelationId } : {}),
                retries: 0,
                maxRetries: 20,
            };
            zaddArgs.push(score, JSON.stringify(task));
        }

        await redis.zadd(this.QUEUE_KEY, ...zaddArgs);
        return items.length;
    }

    static async queueMail(redis: Redis, to: string, templateId: string, data: Record<string, unknown>): Promise<void> {
        await this.queueMails(redis, [{ to, templateId, data }]);
    }

    static async startWorker(redis: Redis): Promise<void> {
        while (!this.isStopped()) {
            try {
                const now = Date.now();
                const tasks = await redis.zrangebyscore(this.QUEUE_KEY, 0, now, 'LIMIT', 0, 5);
                if (this.isStopped()) break;

                if (tasks.length === 0) {
                    if (!this.isStopped()) {
                        await new Promise(resolve => setTimeout(resolve, 5000));
                    }
                    continue;
                }

                for (const taskJson of tasks) {
                    const claimed = await redis.zrem(this.QUEUE_KEY, taskJson);
                    if (claimed === 0) {
                        continue;
                    }

                    let parsedResult: unknown;
                    try {
                        parsedResult = JSON.parse(taskJson);
                    } catch (err) {
                        safeConsoleError('[mail-worker.ts][startWorker] ', err);
                        await workerLogger.warn('mail.queue.corrupt_task', {
                            error: err,
                            resourceType: 'mail_queue',
                            resourceId: this.QUEUE_KEY,
                            resourceLabel: 'mail_queue',
                            metadata: { stage: 'json_parse' }
                        });
                        continue;
                    }

                    const validated = MailTaskSchema.safeParse(parsedResult);
                    if (!validated.success) {
                        safeConsoleError('[mail-worker.ts][startWorker] ', validated.error);
                        await workerLogger.warn('mail.queue.corrupt_task', {
                            error: validated.error,
                            resourceType: 'mail_queue',
                            resourceId: this.QUEUE_KEY,
                            resourceLabel: 'mail_queue',
                            metadata: { stage: 'schema_validation' }
                        });
                        continue;
                    }

                    const task = validated.data;

                    await runWithCorrelationId(task.correlationId, async () => {
                    try {
                        const success = await MailerService.send(redis, task.to, task.templateId, task.data);

                        if (success) {
                            workerLogger.logInfo('[mail-worker.ts][startWorker] Email sent', {
                                templateId: task.templateId,
                                paymentId: typeof task.data.paymentId === 'string' ? task.data.paymentId : null,
                                signupId: task.data.signupId ?? task.data.registrationId ?? null,
                                retries: task.retries,
                            });
                            await workerLogger.info('mail.message.sent', {
                                resourceType: 'email',
                                resourceId: task.templateId,
                                resourceLabel: task.templateId,
                                metadata: this.extractMailMetadata(task.to, task.templateId, task.data, {
                                    retries: task.retries
                                })
                            });
                        } else {
                            throw new Error('MailerService returned false');
                        }
                    } catch (error: unknown) {
                        safeConsoleError('[mail-worker.ts][startWorker] ', error);

                        task.retries += 1;
                        if (task.retries >= task.maxRetries) {
                            await workerLogger.error('mail.message.failed', error, {
                                resourceType: 'email',
                                resourceId: task.templateId,
                                resourceLabel: task.templateId,
                                errorMessage: error instanceof Error ? `${error.message} (max retries reached)` : 'Max retries reached',
                                metadata: this.extractMailMetadata(task.to, task.templateId, task.data, {
                                    retries: task.retries,
                                    max_retries: task.maxRetries
                                })
                            });
                        } else {
                            const delay = 60000 * Math.pow(task.retries, 2);
                            const newScore = Date.now() + delay;

                            await redis.zadd(this.QUEUE_KEY, newScore, JSON.stringify(task));
                        }
                    }
                    });
                }
            } catch (error: unknown) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                const isConnectionFailure =
                    errorMessage.includes('Connection is closed') ||
                    errorMessage.includes('ECONNREFUSED') ||
                    errorMessage.includes('ENOTFOUND');

                if (isConnectionFailure) {
                    safeConsoleError('[mail-worker.ts][startWorker] ', error);
                    throw error;
                }

                safeConsoleError('[mail-worker.ts][startWorker] ', error);
                if (!this.isStopped()) {
                    await new Promise(resolve => setTimeout(resolve, 5000));
                }
            }
        }
    }

    static stopWorker() {
        this.shouldStop = true;
    }
}
