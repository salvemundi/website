import { safeConsoleError } from '../utils/logger.js';
import { type Redis } from 'ioredis';
import { MailWorkerService } from './mail-worker.js';
import { PaymentSuccessEventSchema, ActivitySignupEventSchema } from '@salvemundi/validations';
import { db, schema, eq } from './db.js';
import { z } from 'zod';

interface LocalPaymentSuccessEvent {
    userId?: string | null;
    paymentId: string;
    email: string;
    registrationId?: string | number | null;
    registrationType?: 'event_signup' | 'pub_crawl_signup' | 'trip_signup' | 'membership';
    isContribution?: boolean;
    isNewMember?: boolean;
    qrToken?: string;
    accessToken?: string;
    firstName?: string;
    lastName?: string;
    phoneNumber?: string;
    dateOfBirth?: string;
}

interface LocalActivitySignupEvent {
    email: string;
    name: string;
    eventName: string;
    eventDate: string;
    signupId: string | number;
    qrToken?: string;
    accessToken?: string;
}

const pubCrawlWhatsAppUrlSchema = z.object({
    whatsapp_community_url: z.string().url().nullable().optional()
});

export class EventHandlers {
    private static getDirectusConfig() {
        const url = process.env.DIRECTUS_SERVICE_URL || process.env.DIRECTUS_URL || '';
        const token = process.env.DIRECTUS_STATIC_TOKEN || '';
        return { url, token };
    }

    static async handlePaymentSuccess(redis: Redis, rawPayload: unknown) {
        const data = PaymentSuccessEventSchema.parse(rawPayload) as unknown as LocalPaymentSuccessEvent;
        const { url, token } = this.getDirectusConfig();

        let templateId = 'payment_confirmed';
        let mailData: Record<string, unknown> = {
            paymentId: data.paymentId,
            userId: data.userId,
            registrationId: data.registrationId,
            registrationType: data.registrationType,
            eventName: 'Evenement',
            firstName: data.firstName || 'Lid',
            qrToken: data.qrToken,
            accessToken: data.accessToken
        };

        mailData.hasAccount = data.userId ? true : (data.email ? await this.checkUserHasAccount(url, token, data.email) : false);

        const baseUrl = this.getPublicUrl();
        if (data.registrationId && data.accessToken) {
            const path = data.registrationType === 'membership' || data.isContribution ? '/lidmaatschap/bevestiging' :
                data.registrationType === 'trip_signup' ? '/reis/bevestiging' :
                    '/activiteiten/bevestiging';
            mailData.confirmationUrl = `${baseUrl}${path}?id=${data.registrationId}&t=${data.accessToken}`;
        }

        if (data.isContribution || data.registrationType === 'membership') {
            if (data.isNewMember || !data.userId) return;
            templateId = 'membership_renewal';
            await this.enrichMembershipRenewal(mailData, data, url, token, baseUrl);
        } else if (data.registrationType === 'pub_crawl_signup' && data.registrationId) {
            templateId = 'pub_crawl_ticket';
            const pubCrawlData = await this.preparePubCrawlTickets(data, url, token);
            if (!pubCrawlData) {
                templateId = 'payment_confirmed';
                mailData.eventName = 'Kroegentocht';
                mailData.registrationType = 'pub_crawl_signup';
            } else {
                mailData = { ...mailData, ...pubCrawlData };
            }
        } else {
            await this.enrichGenericEvent(mailData, data, url, token);
        }

        await MailWorkerService.queueMail(redis, data.email, templateId, mailData);
    }

    static async handleActivitySignup(redis: Redis, rawPayload: unknown) {
        const data = ActivitySignupEventSchema.parse(rawPayload) as unknown as LocalActivitySignupEvent;
        const { url, token } = this.getDirectusConfig();
        const hasAccount = await this.checkUserHasAccount(url, token, data.email);

        let confirmationUrl = '';
        if (data.signupId && data.accessToken) {
            const baseUrl = this.getPublicUrl();
            confirmationUrl = `${baseUrl}/activiteiten/bevestiging?id=${data.signupId}&t=${data.accessToken}`;
        }

        await MailWorkerService.queueMail(redis, data.email, 'event-ticket', {
            name: data.name,
            eventName: data.eventName,
            eventDate: data.eventDate,
            signupId: data.signupId,
            qrToken: data.qrToken,
            hasAccount,
            confirmationUrl
        });
    }

    private static getPublicUrl(): string {
        const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '').trim();
        if (!publicUrl) {
            throw new Error('PUBLIC_URL is not configured');
        }
        return publicUrl;
    }

    private static async checkUserHasAccount(url: string, token: string, email: string): Promise<boolean> {
        try {
            const res = await fetch(`${url}/users?filter[email][_eq]=${encodeURIComponent(email)}&fields=id&limit=1`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const json = await res.json() as { data?: unknown[] };
            return (json.data?.length ?? 0) > 0;
        } catch (error) {
            safeConsoleError('[event-handlers.ts][checkUserHasAccount] ', error);
            return false;
        }
    }

    private static async enrichMembershipRenewal(mailData: Record<string, unknown>, data: LocalPaymentSuccessEvent, url: string, token: string, baseUrl: string) {
        try {
            const res = await fetch(`${url}/users/${data.userId}?fields=first_name,membership_expiry`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const json = await res.json() as { data?: { first_name?: string; membership_expiry?: string } };
            mailData.firstName = json.data?.first_name || data.firstName || 'Lid';
            mailData.expiryDate = json.data?.membership_expiry || 'Onbekend';
            
            let amountStr = '20.00';
            try {
                const txn = await db.select({ amount: schema.transactions.amount })
                    .from(schema.transactions)
                    .where(eq(schema.transactions.mollie_id, data.paymentId))
                    .limit(1)
                    .then(rows => rows[0] as { amount: number | null } | undefined);
                if (txn && txn.amount !== null) {
                    amountStr = txn.amount.toFixed(2);
                }
            } catch (dbErr) {
                safeConsoleError('[event-handlers.ts][enrichMembershipRenewal] Failed to fetch transaction amount:', dbErr);
            }
            mailData.amount = amountStr;

            if (!mailData.confirmationUrl && data.paymentId) {
                mailData.confirmationUrl = `${baseUrl}/lidmaatschap/bevestiging?transaction_id=${data.paymentId}&t=${data.accessToken || ''}`;
            }
        } catch (error) {
            safeConsoleError('[event-handlers.ts][enrichMembershipRenewal] ', error);
        }
    }

    private static async preparePubCrawlTickets(data: LocalPaymentSuccessEvent, url: string, token: string) {
        try {
            if (!data.registrationId) return null;
            const signup = await db
                .select({
                    name: schema.pub_crawl_signups.name,
                    amount_tickets: schema.pub_crawl_signups.amount_tickets,
                    event_name: schema.pub_crawl_events.name
                })
                .from(schema.pub_crawl_signups)
                .leftJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
                .where(eq(schema.pub_crawl_signups.id, Number(data.registrationId)))
                .limit(1)
                .then(rows => rows.at(0));
            const tickets = await this.fetchPubCrawlTicketsDb(data.registrationId, signup?.amount_tickets || 1);

            const whatsappCommunityUrl = await this.getPubCrawlWhatsAppLink(Number(data.registrationId));

            return {
                name: signup?.name || 'Deelnemer',
                firstName: (signup?.name || 'Deelnemer').split(' ')[0],
                email: data.email,
                paymentId: data.paymentId,
                signupId: data.registrationId,
                eventName: signup?.event_name || 'Kroegentocht',
                whatsappCommunityUrl,
                tickets: tickets.map((t) => ({
                    ...t,
                    qrToken: t.qr_token ? String(t.qr_token) : ''
                })),
                totalTickets: tickets.length,
                hasAccount: await this.checkUserHasAccount(url, token, data.email)
            };
        } catch (error) {
            safeConsoleError('[event-handlers.ts][preparePubCrawlTickets] ', error);
            return null;
        }
    }

    public static async getPubCrawlWhatsAppLink(signupId: number): Promise<string | null> {
        try {
            const data = await db
                .select({ whatsapp_community_url: schema.pub_crawl_events.whatsapp_community_url })
                .from(schema.pub_crawl_signups)
                .innerJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
                .where(eq(schema.pub_crawl_signups.id, signupId))
                .limit(1)
                .then(res => res[0]);
            const validated = pubCrawlWhatsAppUrlSchema.parse(data);
            return validated.whatsapp_community_url ?? null;
        } catch (error) {
            safeConsoleError('[event-handlers.ts][getPubCrawlWhatsAppLink] ', error);
            throw error;
        }
    }

    private static async enrichGenericEvent(mailData: Record<string, unknown>, data: LocalPaymentSuccessEvent, url: string, token: string) {
        try {
            if (data.registrationType === 'trip_signup') {
                if (!data.registrationId) return;
                const tripSignup = await db
                    .select({
                        first_name: schema.trip_signups.first_name,
                        trip_name: schema.trips.name,
                    })
                    .from(schema.trip_signups)
                    .leftJoin(schema.trips, eq(schema.trip_signups.trip_id, schema.trips.id))
                    .where(eq(schema.trip_signups.id, Number(data.registrationId)))
                    .limit(1)
                    .then((rows) => rows.at(0));

                if (tripSignup?.first_name) {
                    mailData.firstName = tripSignup.first_name;
                }
                if (tripSignup?.trip_name) {
                    mailData.eventName = tripSignup.trip_name;
                }
                return;
            }

            const signupRes = await fetch(`${url}/items/event_signups/${data.registrationId}?fields=event_id,first_name,qr_token`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const json = await signupRes.json() as { data?: { first_name?: string; qr_token?: string; event_id?: number | string } };
            const signup = json.data;
            mailData.firstName = signup?.first_name || mailData.firstName;
            if (signup?.qr_token) mailData.qrToken = signup.qr_token;

            const eventId = signup?.event_id;
            if (eventId) {
                const eventRes = await fetch(`${url}/items/events/${eventId}?fields=name`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const eventJson = await eventRes.json() as { data?: { name?: string } };
                mailData.eventName = eventJson.data?.name || mailData.eventName;
            }
        } catch (error) {
            safeConsoleError('[event-handlers.ts][enrichGenericEvent] ', error);
        }
    }

    private static async fetchPubCrawlTicketsDb(signupId: string | number, expectedCount: number) {
        for (let i = 0; i < 5; i++) {
            const tickets = await db
                .select({
                    name: schema.pub_crawl_tickets.name,
                    initial: schema.pub_crawl_tickets.initial,
                    qr_token: schema.pub_crawl_tickets.qr_token
                })
                .from(schema.pub_crawl_tickets)
                .where(eq(schema.pub_crawl_tickets.signup_id, Number(signupId)));
            if (tickets.length >= expectedCount) return tickets;
            await new Promise(r => setTimeout(r, 1000));
        }
        return [];
    }
}