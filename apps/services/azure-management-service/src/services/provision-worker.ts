import { safeConsoleError, logInfo } from '../utils/logger.js';
import { db } from '@salvemundi/db';
import { logEvent, runWithCorrelationId, withCorrelationHeader } from '@salvemundi/logging';
import { type Redis } from 'ioredis';
import { GraphService } from './graph.service.js';
import { TokenService } from './token.service.js';
import { z } from 'zod';

const ProvisionTaskSchema = z.object({
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    phoneNumber: z.string().optional(),
    dateOfBirth: z.string().optional(),
    paymentId: z.string().optional(),
    correlationId: z.string().optional(),
    retries: z.number(),
    maxRetries: z.number()
});

type ProvisionTask = z.infer<typeof ProvisionTaskSchema>;

export class ProvisionWorkerService {
    private static readonly QUEUE_KEY = 'v7:queue:provision:new_user';
    private static shouldStop = false;

    private static isStopped(): boolean {
        return this.shouldStop;
    }

    static async queueProvisioning(redis: Redis, data: Omit<ProvisionTask, 'retries' | 'maxRetries'>) {
        const task: ProvisionTask = {
            ...data,
            retries: 0,
            maxRetries: 10
        };
        await redis.zadd(this.QUEUE_KEY, Date.now(), JSON.stringify(task));
    }

    static async start(redis: Redis) {
        logInfo('[provision-worker.ts][start] Starting worker loop...');

        while (!this.isStopped()) {
            try {
                const tasks = await redis.zrangebyscore(this.QUEUE_KEY, 0, Date.now(), 'LIMIT', 0, 5);
                if (this.isStopped()) break;

                if (tasks.length === 0) {
                    if (!this.isStopped()) {
                        await new Promise(resolve => setTimeout(resolve, 5000));
                    }
                    continue;
                }

                for (const taskJson of tasks) {
                    let taskRaw: unknown;
                    try {
                        taskRaw = JSON.parse(taskJson);
                    } catch (_err) {
                        await redis.zrem(this.QUEUE_KEY, taskJson);
                        continue;
                    }

                    const parsed = ProvisionTaskSchema.safeParse(taskRaw);
                    if (!parsed.success) {
                        await redis.zrem(this.QUEUE_KEY, taskJson);
                        continue;
                    }

                    const task = parsed.data;

                    await runWithCorrelationId(task.correlationId, async () => {
                    try {
                        const normalize = (str: string) => {
                            return str
                                .toLowerCase()
                                .normalize('NFD')
                                .replace(/[\u0300-\u036f]/g, '')
                                .replace(/[^a-z0-9]/g, '.')
                                .replace(/\.+/g, '.')
                                .trim();
                        };

                        const upnPrefix = `${normalize(task.firstName)}.${normalize(task.lastName)}`.replace(/\.+/g, '.').replace(/^\.|\.$/g, '');

                        const token = await TokenService.getAccessToken(redis);
                        const upn = typeof GraphService.generateUniqueUpn === 'function'
                            ? await GraphService.generateUniqueUpn(upnPrefix, token)
                            : `${upnPrefix}@salvemundi.nl`;

                        logInfo(`[provision-worker.ts][start] Provisioning ${task.email} as ${upn}...`);

                        const formatLocalDate = (date: Date) => {
                            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                        };
                        const now = new Date();
                        const paymentDate = formatLocalDate(now);
                        const expiryDate = formatLocalDate(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));

                        const activeGroupId = (process.env.AZURE_ACTIVE_LID_GROUP_ID || '').replace(/^"|"$/g, '').trim();
                        if (!activeGroupId) {
                            throw new Error('AZURE_ACTIVE_LID_GROUP_ID environment variable is required');
                        }

                        const result = await GraphService.createUser(
                            upn,
                            task.firstName,
                            task.lastName,
                            token,
                            task.email,
                            task.phoneNumber,
                            task.dateOfBirth,
                            paymentDate,
                            expiryDate
                        );

                        logInfo(`[provision-worker.ts][start] Azure account created for ${task.email}`);

                        try {
                            logInfo(`[provision-worker.ts][start] Adding user to group ${activeGroupId}...`);
                            await GraphService.addGroupMember(activeGroupId, result.id, token);
                        } catch (groupErr: unknown) {
                            const groupErrorMessage = groupErr instanceof Error ? groupErr.message : String(groupErr);
                            safeConsoleError(`[provision-worker.ts][start] Failed to add user to active lid group: ${groupErrorMessage}`);
                        }

                        if (process.env.AZURE_SYNC_SERVICE_URL) {
                            logInfo('[provision-worker.ts][start] Triggering immediate sync', { entraId: result.id, paymentId: task.paymentId ?? null });
                            const syncRes = await fetch(`${process.env.AZURE_SYNC_SERVICE_URL}/api/sync/run/${encodeURIComponent(result.id)}`, {
                                method: 'POST',
                                headers: withCorrelationHeader({ 'Authorization': `Bearer ${process.env.INTERNAL_SERVICE_TOKEN}` })
                            });

                            if (!syncRes.ok) {
                                const errorText = await syncRes.text();
                                throw new Error(`Sync service failed: ${errorText}`);
                            }
                            logInfo('[provision-worker.ts][start] Sync completed', { entraId: result.id, paymentId: task.paymentId ?? null });
                        }

                        logInfo('[provision-worker.ts][start] Sending combined welcome & payment email', { entraId: result.id, paymentId: task.paymentId ?? null });

                        const mailRes = await fetch(`${process.env.MAIL_SERVICE_URL}/api/mail/send`, {
                            method: 'POST',
                            headers: withCorrelationHeader({
                                'Authorization': `Bearer ${process.env.INTERNAL_SERVICE_TOKEN}`,
                                'Content-Type': 'application/json'
                            }),
                            body: JSON.stringify({
                                to: task.email,
                                templateId: 'welcome_payment',
                                data: {
                                    firstName: task.firstName,
                                    accountEmail: result.userPrincipalName,
                                    temporaryPassword: result.temporaryPassword,
                                    expiryDate: expiryDate,
                                    userId: result.id
                                }
                            })
                        });

                        if (!mailRes.ok) throw new Error(`Mail service failed: ${mailRes.statusText}`);
                        logInfo(`[provision-worker.ts][start] [${task.email}] Welcome email successful.`);

                        await redis.zrem(this.QUEUE_KEY, taskJson);
                    } catch (error: unknown) {
                        const errorMessage = error instanceof Error ? error.message : String(error);
                        const errorStatus = (error as { status?: number }).status;
                        safeConsoleError(`[provision-worker.ts][start] [${task.email}] Failed:`, errorMessage);

                        if (errorMessage.includes('already exists') || errorStatus === 409) {
                            logInfo('[provision-worker.ts][start] User already exists. Removing task.', { paymentId: task.paymentId ?? null });
                            await redis.zrem(this.QUEUE_KEY, taskJson);
                            return;
                        }

                        task.retries += 1;
                        await redis.zrem(this.QUEUE_KEY, taskJson);

                        if (task.retries < task.maxRetries) {
                            const delay = 30000 * Math.pow(task.retries, 2);
                            await redis.zadd(this.QUEUE_KEY, Date.now() + delay, JSON.stringify(task));
                        } else {
                            safeConsoleError('[provision-worker.ts][start] Max retries reached.', { paymentId: task.paymentId ?? null });
                            await logEvent(
                                {
                                    action: 'sync.membership.provisioning_failed',
                                    actorType: 'service',
                                    actorLabel: 'azure-management-service',
                                    resourceType: 'user',
                                    resourceId: task.paymentId ?? null,
                                    resourceLabel: task.paymentId ?? 'new_user',
                                    error,
                                    errorMessage,
                                    metadata: {
                                        email: task.email,
                                        payment_id: task.paymentId ?? null,
                                        retries: task.retries,
                                        max_retries: task.maxRetries
                                    }
                                },
                                db
                            );
                        }
                    }
                    });
                }
            } catch (loopErr: unknown) {
                const loopErrorMessage = loopErr instanceof Error ? loopErr.message : String(loopErr);
                safeConsoleError('[provision-worker.ts][start] Loop Error:', loopErrorMessage);
                if (!this.isStopped()) {
                    await new Promise(resolve => setTimeout(resolve, 5000));
                }
            }
        }
    }

    static stop() {
        this.shouldStop = true;
    }
}