import { safeConsoleError, logInfo } from '../utils/logger.js';
import { runWithCorrelationId, withCorrelationHeader } from '@salvemundi/logging';
import { type Redis } from 'ioredis';
import { SyncJob } from './sync/sync-job.js';
import { TokenService } from './token.service.js';
import { DbService } from './db.service.js';
import { AuditService } from './audit.service.js';
import { ManagementService } from './management.service.js';
import { GROUP_ACTIVE_LID, GROUP_EXPIRED_LID } from './sync/sync-types.js';
import { z } from 'zod';

const ProvisionTaskSchema = z.object({
    userId: z.string(),
    paymentId: z.string().optional(),
    correlationId: z.string().optional(),
    retries: z.number(),
    maxRetries: z.number()
});

type ProvisionTask = z.infer<typeof ProvisionTaskSchema>;

export class ProvisionWorkerService {
    private static readonly QUEUE_KEY = 'v7:queue:provision:sync_existing';
    private static shouldStop = false;

    private static isStopped(): boolean {
        return this.shouldStop;
    }

    static async queueProvisioning(redis: Redis, userId: string, paymentId?: string, correlationId?: string) {
        const task: ProvisionTask = {
            userId,
            paymentId,
            correlationId,
            retries: 0,
            maxRetries: 10
        };

        await redis.zadd(this.QUEUE_KEY, Date.now(), JSON.stringify(task));
    }

    static async start(redis: Redis) {
        logInfo('[provision-worker.ts][start] ', 'Starting background worker loop...');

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
                    if (this.isStopped()) break;

                    let taskRaw: unknown;
                    try {
                        taskRaw = JSON.parse(taskJson);
                    } catch (parseError: unknown) {
                        const typedParseError = parseError instanceof Error ? parseError : new Error(String(parseError));
                        safeConsoleError('[provision-worker.ts][start] ', `Failed to parse JSON, removing corrupt task: ${taskJson} - ${typedParseError.message}`);
                        await redis.zrem(this.QUEUE_KEY, taskJson);
                        continue;
                    }

                    const parsed = ProvisionTaskSchema.safeParse(taskRaw);
                    if (!parsed.success) {
                        safeConsoleError('[provision-worker.ts][start] ', `Invalid task schema, removing corrupt task: ${taskJson}`);
                        await redis.zrem(this.QUEUE_KEY, taskJson);
                        continue;
                    }

                    const task = parsed.data;

                    await runWithCorrelationId(task.correlationId, async () => {
                    try {
                        logInfo('[provision-worker.ts][start] Provisioning user', { userId: task.userId, paymentId: task.paymentId ?? null });

                        const user = await DbService.getUserById(task.userId) || await DbService.getUserByEntraId(task.userId);
                        if (user && task.paymentId) {
                            const alreadyProcessed = await DbService.hasPaymentBeenProcessed(task.paymentId);
                            if (alreadyProcessed) {
                                logInfo('[provision-worker.ts][start] Payment has already been processed, skipping renewal.', { userId: user.id, paymentId: task.paymentId });
                                await redis.zrem(this.QUEUE_KEY, taskJson);
                                return;
                            }

                            const today = new Date();
                            const todayStr = today.toISOString().split('T')[0];

                            const transaction = await DbService.getTransactionByMollieId(task.paymentId);
                            const paymentDateStr = transaction?.created_at
                                ? new Date(transaction.created_at).toISOString().split('T')[0]
                                : todayStr;

                            const currentExpiry = user.membership_expiry ? new Date(user.membership_expiry) : null;
                            const baseDate = (currentExpiry && currentExpiry > today) ? currentExpiry : today;
                            const newExpiry = new Date(baseDate);
                            newExpiry.setFullYear(newExpiry.getFullYear() + 1);
                            const newExpiryStr = newExpiry.toISOString().split('T')[0];

                            logInfo('[provision-worker.ts][start] ', `Extending membership_expiry for user ${user.id} (${user.email}) from ${user.membership_expiry || 'none'} to ${newExpiryStr} and setting originalPaymentDate to ${paymentDateStr}`);

                            await DbService.updateUser(user.id, {
                                membership_expiry: newExpiryStr,
                                membership_status: 'active',
                                status: 'active',
                                originele_betaaldatum: paymentDateStr
                            });
                            await DbService.markPaymentProcessed(task.paymentId);

                            if (user.entra_id) {
                                const mgmtUrl = process.env.AZURE_MANAGEMENT_SERVICE_URL;
                                const mgmtToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
                                if (mgmtUrl && mgmtToken) {
                                    await fetch(`${mgmtUrl}/api/users/${encodeURIComponent(user.entra_id)}`, {
                                        method: 'PATCH',
                                        headers: withCorrelationHeader({
                                            'Authorization': `Bearer ${mgmtToken}`,
                                            'Content-Type': 'application/json'
                                        }),
                                        body: JSON.stringify({ 
                                            membershipExpiry: newExpiryStr,
                                            originalPaymentDate: paymentDateStr
                                        })
                                    }).catch(err => safeConsoleError('[provision-worker.ts][start] ', `Failed to patch Entra ID membershipExpiry: ${err instanceof Error ? err.message : String(err)}`));
                                }

                                if (GROUP_ACTIVE_LID) {
                                    await ManagementService.addGroupMember(GROUP_ACTIVE_LID, user.entra_id).catch(err => safeConsoleError('[provision-worker.ts][start] ', `Failed to add user to active group: ${err instanceof Error ? err.message : String(err)}`));
                                }
                                if (GROUP_EXPIRED_LID) {
                                    await ManagementService.removeGroupMember(GROUP_EXPIRED_LID, user.entra_id).catch(() => {});
                                }
                            }

                            await AuditService.logMembershipRenewal(user.email || '', user.id, task.paymentId, user.membership_expiry, newExpiryStr);
                        } else if (user) {
                            const token = await TokenService.getAccessToken(redis);
                            await SyncJob.syncByEntraId(redis, task.userId, token);
                        }

                        await redis.zrem(this.QUEUE_KEY, taskJson);
                        logInfo('[provision-worker.ts][start] ', `Successfully provisioned user ${task.userId}`);
                    } catch (error: unknown) {
                        const typedError = error instanceof Error ? error : new Error(String(error));
                        safeConsoleError('[provision-worker.ts][start] ', `Failed provisioning for user ${task.userId}: ${typedError.message}`);

                        task.retries += 1;
                        await redis.zrem(this.QUEUE_KEY, taskJson);

                        if (task.retries < task.maxRetries) {
                            const delay = 10000 * Math.pow(task.retries, 2);
                            await redis.zadd(this.QUEUE_KEY, Date.now() + delay, JSON.stringify(task));
                            logInfo('[provision-worker.ts][start] ', `Retrying in ${delay / 1000}s (Attempt ${task.retries}).`);
                        } else {
                            safeConsoleError('[provision-worker.ts][start] ', `MAX RETRIES reached for user ${task.userId}. Dropping task.`);
                            await AuditService.logMembershipRenewalFailed(task.userId, task.paymentId, typedError, {
                                retries: task.retries,
                                max_retries: task.maxRetries
                            });
                        }
                    }
                    });
                }
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                const errorMessage = typedError.message;
                const isConnectionFailure =
                    errorMessage.includes('Connection is closed') ||
                    errorMessage.includes('ECONNREFUSED') ||
                    errorMessage.includes('ENOTFOUND');

                if (isConnectionFailure) {
                    safeConsoleError('[provision-worker.ts][start] ', typedError);
                    throw typedError;
                }

                safeConsoleError('[provision-worker.ts][start] ', typedError);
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