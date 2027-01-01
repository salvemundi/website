import { withCorrelationHeader } from '@salvemundi/logging';
import { safeConsoleError, logInfo } from '../utils/logger.js';
import { type Redis } from 'ioredis';
import { DbService } from './db.service.js';
import {
    msUntilNextAmsterdamRun,
    runEventReminderCheck,
    type ReminderMailRequest,
} from './event-reminder.utils.js';

export class EventReminderJob {
    private static shouldStop = false;

    private static getConfig() {
        const mailUrl = process.env.MAIL_SERVICE_URL?.trim().replace(/\/+$/, '');
        const token = process.env.INTERNAL_SERVICE_TOKEN?.trim();
        const publicUrl = (process.env.PUBLIC_URL || process.env.NEXT_PUBLIC_SITE_URL)?.trim();
        return { mailUrl, token, publicUrl };
    }

    static async start(redis: Redis) {
        logInfo('[event-reminder.job.ts][start] ', 'Starting daily monitoring loop (09:00 Europe/Amsterdam)...');

        while (!this.shouldStop) {
            try {
                await this.runCheck(redis);

                const delay = msUntilNextAmsterdamRun(9, 0);
                logInfo('[event-reminder.job.ts][start] ', `Next check scheduled in ${Math.round(delay / 1000 / 60 / 60)} hours.`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                safeConsoleError('[event-reminder.job.ts][start] ', `Loop Error: ${typedError.message}`);
                await new Promise(resolve => setTimeout(resolve, 60000));
            }
        }
    }

    static async runCheck(redis: Redis) {
        logInfo('[event-reminder.job.ts][runCheck] ', 'Running upcoming event & pub crawl reminder scan (3d + 0d)...');

        const { mailUrl, token, publicUrl } = this.getConfig();

        await runEventReminderCheck({
            isFlagActive: (key) => DbService.isFlagActive(key),
            getUpcomingEvents: (daysAhead) => DbService.getUpcomingEvents(daysAhead),
            getPaidEventSignups: (eventId) => DbService.getPaidEventSignups(eventId),
            getUpcomingPubCrawlEvents: (daysAhead) => DbService.getUpcomingPubCrawlEvents(daysAhead),
            getPaidPubCrawlSignupsWithTickets: (pubCrawlEventId) => DbService.getPaidPubCrawlSignupsWithTickets(pubCrawlEventId),
            claimNotification: async (key, ttlSeconds) => {
                const result = await redis.set(key, '1', 'EX', ttlSeconds, 'NX');
                return result === 'OK';
            },
            releaseNotification: async (key) => {
                await redis.del(key);
            },
            sendMail: async (payload: ReminderMailRequest) => {
                if (!mailUrl || !token) return false;
                const response = await fetch(`${mailUrl}/api/mail/send`, {
                    method: 'POST',
                    headers: withCorrelationHeader({
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json',
                    }),
                    body: JSON.stringify(payload),
                });
                return response.ok;
            },
            getPublicUrl: () => publicUrl,
            logInfo: (message) => logInfo('[event-reminder.job.ts][runCheck] ', message),
            logError: (message) => safeConsoleError('[event-reminder.job.ts][runCheck] ', message),
        });
    }

    static stop() {
        this.shouldStop = true;
    }
}
