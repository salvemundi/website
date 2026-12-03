import { type Redis } from 'ioredis';
import { safeConsoleError, logInfo, logWarn } from '../../utils/logger.js';
import { DbService } from '../db.service.js';
import { desiredWhitelistEntry, planWhitelistOps, type WhitelistEntry } from './mc-whitelist-plan.js';
import { getWhitelistWebhookConfig, sendWhitelistWebhook } from './mc-whitelist-webhook.js';

/**
 * Daily reconcile of the Minecraft whitelist with the members' Minecraft names and memberships:
 * expired members are removed, renewed members are added again, and the first run backfills
 * all existing accounts. The last successfully synced state per user is kept in a Redis hash,
 * so a failed webhook call is simply retried on the next run.
 */
export class McWhitelistSyncJob {
    static readonly FLAG_KEY = 'mc_whitelist_sync';
    private static readonly STATE_KEY = 'v7:mc-whitelist:state';
    private static readonly LAST_RUN_KEY = 'v7:mc-whitelist:last-run';
    private static readonly LOCK_KEY = 'lock:mc-whitelist:run';
    private static shouldStop = false;

    static async start(redis: Redis) {
        logInfo('[mc-whitelist-sync.job.ts][start] ', 'Starting daily whitelist sync loop...');

        while (!this.shouldStop) {
            try {
                await this.runCheck(redis);

                const now = new Date();
                const nextRun = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 7, 30, 0);
                const delay = nextRun.getTime() - now.getTime();

                logInfo('[mc-whitelist-sync.job.ts][start] ', `Next sync scheduled in ${Math.round(delay / 1000 / 60 / 60)} hours.`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                safeConsoleError('[mc-whitelist-sync.job.ts][start] ', `Loop Error: ${typedError.message}`);
                await new Promise(resolve => setTimeout(resolve, 60000));
            }
        }
    }

    static async runCheck(redis: Redis) {
        const today = this.todayInAmsterdam();

        if (await redis.get(this.LAST_RUN_KEY) === today) {
            logInfo('[mc-whitelist-sync.job.ts][runCheck] ', `Already synced today (${today}). Skipping.`);
            return;
        }

        const hasLock = await redis.set(this.LOCK_KEY, 'running', 'EX', 1800, 'NX');
        if (!hasLock) {
            logInfo('[mc-whitelist-sync.job.ts][runCheck] ', 'Another instance is currently running the whitelist sync. Skipping.');
            return;
        }

        try {
            if (!await DbService.isFlagActive(this.FLAG_KEY)) {
                logInfo('[mc-whitelist-sync.job.ts][runCheck] ', 'Minecraft whitelist sync is DISABLED via feature flag. Skipping run.');
                return;
            }

            const config = getWhitelistWebhookConfig();
            if (!config) {
                logWarn('[mc-whitelist-sync.job.ts][runCheck] ', 'Missing MC_WHITELIST_WEBHOOK_URL or MC_WHITELIST_WEBHOOK_TOKEN. Cannot sync.');
                return;
            }

            const members = await DbService.getAllUsers();
            const storedState = new Map(Object.entries(await redis.hgetall(this.STATE_KEY)));
            const stats = { added: 0, removed: 0, failedUsers: 0 };

            const reconcile = async (userId: string, desired: WhitelistEntry | null) => {
                const stored = this.parseEntry(storedState.get(userId));

                for (const op of planWhitelistOps(stored, desired)) {
                    if (!await sendWhitelistWebhook(config, userId, op)) {
                        // Keep the old state so this user is retried on the next run
                        stats.failedUsers++;
                        return;
                    }
                    if (op.action === 'add') stats.added++;
                    else stats.removed++;
                }

                if (desired) await redis.hset(this.STATE_KEY, userId, JSON.stringify(desired));
                else if (stored) await redis.hdel(this.STATE_KEY, userId);
            };

            const memberIds = new Set<string>();
            for (const member of members) {
                if (this.shouldStop) return;
                memberIds.add(member.id);
                await reconcile(member.id, desiredWhitelistEntry(member, today));
            }

            // Users that were synced before but no longer exist (e.g. deleted accounts)
            for (const userId of storedState.keys()) {
                if (this.shouldStop) return;
                if (!memberIds.has(userId)) await reconcile(userId, null);
            }

            logInfo('[mc-whitelist-sync.job.ts][runCheck] ', `Whitelist sync done: ${stats.added} added, ${stats.removed} removed, ${stats.failedUsers} users failed.`);

            // A run with failures is not marked as done, so a restart retries it the same day
            if (stats.failedUsers === 0) {
                await redis.set(this.LAST_RUN_KEY, today, 'EX', 86400 * 2);
            }
        } finally {
            await redis.del(this.LOCK_KEY);
        }
    }

    private static parseEntry(raw: string | undefined): WhitelistEntry | null {
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw) as Partial<WhitelistEntry>;
            return typeof parsed.name === 'string' && typeof parsed.listed === 'boolean'
                ? { name: parsed.name, listed: parsed.listed }
                : null;
        } catch {
            return null;
        }
    }

    private static todayInAmsterdam(): string {
        // sv-SE formats as YYYY-MM-DD
        return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
    }

    static stop() {
        this.shouldStop = true;
    }
}
