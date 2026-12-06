import { type schema } from '@salvemundi/db';

export type ReminderEventRow = typeof schema.events.$inferSelect;
export type ReminderEventSignupRow = typeof schema.event_signups.$inferSelect;
export type ReminderPubCrawlEventRow = typeof schema.pub_crawl_events.$inferSelect;
export type ReminderPubCrawlSignupRow = typeof schema.pub_crawl_signups.$inferSelect;
export type ReminderPubCrawlTicketRow = typeof schema.pub_crawl_tickets.$inferSelect;

export interface PubCrawlSignupWithTickets {
    signup: ReminderPubCrawlSignupRow;
    tickets: ReminderPubCrawlTicketRow[];
}

export interface ReminderMailRequest {
    to: string;
    templateId: 'event_reminder';
    data: Record<string, unknown>;
}

export interface EventReminderDeps {
    isFlagActive: (key: string) => Promise<boolean>;
    getUpcomingEvents: (daysAhead: number) => Promise<ReminderEventRow[]>;
    getPaidEventSignups: (eventId: number) => Promise<ReminderEventSignupRow[]>;
    getUpcomingPubCrawlEvents: (daysAhead: number) => Promise<ReminderPubCrawlEventRow[]>;
    getPaidPubCrawlSignupsWithTickets: (pubCrawlEventId: number) => Promise<PubCrawlSignupWithTickets[]>;
    claimNotification: (key: string, ttlSeconds: number) => Promise<boolean>;
    releaseNotification: (key: string) => Promise<void>;
    sendMail: (payload: ReminderMailRequest) => Promise<boolean>;
    getPublicUrl: () => string | undefined;
    logInfo?: (message: string) => void;
    logError?: (message: string) => void;
}

export const REMINDER_WINDOWS_DAYS = [3, 0] as const;
const REMINDER_TTL_SECONDS = 86400 * 30;
const AMSTERDAM_TIMEZONE = 'Europe/Amsterdam';

export function getAmsterdamDateString(daysAhead = 0, now: Date = new Date()): string {
    const shifted = new Date(now.getTime() + daysAhead * 86400 * 1000);
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: AMSTERDAM_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(shifted);
}

export function msUntilNextAmsterdamRun(targetHour = 9, targetMinute = 0, now: Date = new Date()): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: AMSTERDAM_TIMEZONE,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    }).formatToParts(now);

    const hour = Number(parts.find(p => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find(p => p.type === 'minute')?.value ?? '0');
    const second = Number(parts.find(p => p.type === 'second')?.value ?? '0');

    const currentSeconds = hour * 3600 + minute * 60 + second;
    const targetSeconds = targetHour * 3600 + targetMinute * 60;
    const deltaSeconds = targetSeconds > currentSeconds
        ? targetSeconds - currentSeconds
        : 86400 - currentSeconds + targetSeconds;

    return Math.max(deltaSeconds * 1000, 60_000);
}

function normalizePublicUrl(url: string | undefined): string | undefined {
    const trimmed = url?.trim().replace(/\/+$/, '');
    return trimmed || undefined;
}

function formatTicketHolderName(ticket: ReminderPubCrawlTicketRow, fallback: string): string {
    const name = ticket.name?.trim() || '';
    const initial = ticket.initial?.trim().replace(/\.$/, '') || '';
    const combined = [name, initial ? `${initial}.` : ''].filter(Boolean).join(' ').trim();
    return combined || fallback;
}

function extractPubCrawlTime(dateStr: string | null): string | undefined {
    if (!dateStr) return undefined;
    const match = dateStr.match(/[T\s](\d{2}:\d{2})/);
    return match?.[1] && match[1] !== '00:00' ? match[1] : undefined;
}

export function buildActivityReminderPayload(
    event: ReminderEventRow,
    signup: ReminderEventSignupRow,
    daysAhead: number,
    publicUrl?: string
): ReminderMailRequest | null {
    const recipient = signup.participant_email?.trim();
    if (!recipient) return null;

    const isEventDay = daysAhead === 0;
    const hasAccount = Boolean(signup.directus_relations);
    const baseUrl = normalizePublicUrl(publicUrl);

    let ticketUrl: string | undefined;
    if (baseUrl) {
        if (hasAccount) {
            ticketUrl = `${baseUrl}/profiel/tickets`;
        } else if (signup.qr_token) {
            ticketUrl = `${baseUrl}/activiteiten/bevestiging?id=${signup.id}&transaction_id=${encodeURIComponent(signup.qr_token)}`;
        }
    }

    return {
        to: recipient,
        templateId: 'event_reminder',
        data: {
            subject: isEventDay
                ? `Vandaag: ${event.name} — je ticket staat klaar!`
                : `Herinnering: ${event.name}`,
            isEventDay,
            name: signup.participant_name || 'Deelnemer',
            eventName: event.name,
            eventDate: event.event_date,
            eventTime: event.event_time ? event.event_time.slice(0, 5) : undefined,
            location: event.location || 'Nog te bepalen',
            qrToken: signup.qr_token || undefined,
            hasAccount,
            ticketUrl,
            contactEmail: event.contact?.includes('@') ? event.contact : undefined,
        },
    };
}

export function buildPubCrawlReminderPayload(
    event: ReminderPubCrawlEventRow,
    signup: ReminderPubCrawlSignupRow,
    tickets: ReminderPubCrawlTicketRow[],
    daysAhead: number,
    publicUrl?: string
): ReminderMailRequest | null {
    const recipient = signup.email?.trim();
    if (!recipient) return null;

    const isEventDay = daysAhead === 0;
    const hasAccount = Boolean(signup.directus_relations);
    const baseUrl = normalizePublicUrl(publicUrl);
    const fallbackName = signup.name || 'Deelnemer';

    const formattedTickets = tickets
        .filter(t => Boolean(t.qr_token))
        .map(t => ({
            name: formatTicketHolderName(t, fallbackName),
            qrToken: t.qr_token,
        }));

    return {
        to: recipient,
        templateId: 'event_reminder',
        data: {
            subject: isEventDay
                ? `Vandaag: ${event.name} — je tickets staan klaar!`
                : `Herinnering: ${event.name}`,
            isEventDay,
            name: fallbackName,
            eventName: event.name,
            eventDate: event.date ? event.date.slice(0, 10) : '',
            eventTime: extractPubCrawlTime(event.date),
            groupName: signup.group_name || undefined,
            totalTickets: formattedTickets.length || signup.amount_tickets || 1,
            tickets: formattedTickets.length > 0 ? formattedTickets : undefined,
            hasAccount,
            // Guests receive all QR codes inline in the email — never link them to a login wall
            ticketUrl: hasAccount && baseUrl ? `${baseUrl}/profiel/tickets` : undefined,
            contactEmail: event.email.includes('@') ? event.email : undefined,
        },
    };
}

async function dispatchIdempotentReminder(
    key: string,
    payload: ReminderMailRequest | null,
    deps: EventReminderDeps
): Promise<boolean> {
    if (!payload) return false;

    const claimed = await deps.claimNotification(key, REMINDER_TTL_SECONDS);
    if (!claimed) return false;

    try {
        const sent = await deps.sendMail(payload);
        if (!sent) {
            await deps.releaseNotification(key);
            return false;
        }
        return true;
    } catch (error: unknown) {
        await deps.releaseNotification(key);
        const message = error instanceof Error ? error.message : String(error);
        deps.logError?.(`Error notifying ${payload.to}: ${message}`);
        return false;
    }
}

export async function runEventReminderCheck(
    deps: EventReminderDeps,
    windows: readonly number[] = REMINDER_WINDOWS_DAYS
): Promise<{ sentCount: number }> {
    const isActive = await deps.isFlagActive('mail_event_reminders');
    if (!isActive) {
        deps.logInfo?.('Automated event reminders are DISABLED via feature flag. Skipping run.');
        return { sentCount: 0 };
    }

    const publicUrl = deps.getPublicUrl();
    let sentCount = 0;

    for (const daysAhead of windows) {
        const [upcomingEvents, upcomingPubCrawls] = await Promise.all([
            deps.getUpcomingEvents(daysAhead),
            deps.getUpcomingPubCrawlEvents(daysAhead),
        ]);

        deps.logInfo?.(
            `Found ${upcomingEvents.length} events and ${upcomingPubCrawls.length} pub crawls scheduled in ${daysAhead} day(s).`
        );

        for (const event of upcomingEvents) {
            const signups = await deps.getPaidEventSignups(event.id);
            for (const signup of signups) {
                const key = `v7:mail:notified:event:${signup.id}:reminder_${daysAhead}d`;
                const payload = buildActivityReminderPayload(event, signup, daysAhead, publicUrl);
                if (await dispatchIdempotentReminder(key, payload, deps)) {
                    sentCount += 1;
                }
            }
        }

        for (const pubCrawl of upcomingPubCrawls) {
            const signupsWithTickets = await deps.getPaidPubCrawlSignupsWithTickets(pubCrawl.id);
            for (const { signup, tickets } of signupsWithTickets) {
                const key = `v7:mail:notified:pub_crawl:${signup.id}:reminder_${daysAhead}d`;
                const payload = buildPubCrawlReminderPayload(pubCrawl, signup, tickets, daysAhead, publicUrl);
                if (await dispatchIdempotentReminder(key, payload, deps)) {
                    sentCount += 1;
                }
            }
        }
    }

    return { sentCount };
}
