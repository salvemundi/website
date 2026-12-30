'use server';

import {
    type PubCrawlTicket,
    pubCrawlTicketSchema,
    pubCrawlSignupInputSchema
} from '@salvemundi/validations/schema/pub-crawl.zod';
import { z } from 'zod';

import { getEnrichedSession } from '@/server/auth/auth-utils';

import { safeConsoleError } from '@/shared/lib/logger';
import { requireActionOrigin } from '@/server/utils/request-utils';
import { financeApiClient } from '@/server/integrations/FinanceApiClient';
import { executeKroegentochtPaymentWithRollback } from '@/server/internal/kroegentocht/kroegentocht-payment.utils';
import { createPubCrawlSignupDb, deletePubCrawlSignupDb } from '@/server/internal/kroegentocht/kroegentocht-signup-db.utils';
import { createPubCrawlTicketsDb, deletePubCrawlTicketsBySignupIdDb } from '@/server/internal/kroegentocht/kroegentocht-ticket-db.utils';
import { fetchPubCrawlEventsDb } from '@/server/internal/kroegentocht/kroegentocht-event-db.utils';
import { signupOwnerWhere } from '@/server/internal/leden/signup-owner';

import { db, schema } from '@salvemundi/db';
import { eq, and } from 'drizzle-orm';
import crypto from 'crypto';

const PUB_CRAWL_TICKET_PRICE_EUR = 1;

export async function getKroegentochtTickets(): Promise<PubCrawlTicket[]> {
    const session = await getEnrichedSession();
    if (!session?.user.email) {
        return [];
    }

    try {
        const rows = await db.select({
            id: schema.pub_crawl_tickets.id,
            signup_id: schema.pub_crawl_tickets.signup_id,
            name: schema.pub_crawl_tickets.name,
            initial: schema.pub_crawl_tickets.initial,
            qr_token: schema.pub_crawl_tickets.qr_token,
            event_name: schema.pub_crawl_events.name
        })
        .from(schema.pub_crawl_tickets)
        .innerJoin(schema.pub_crawl_signups, eq(schema.pub_crawl_tickets.signup_id, schema.pub_crawl_signups.id))
        .innerJoin(schema.pub_crawl_events, eq(schema.pub_crawl_signups.pub_crawl_event_id, schema.pub_crawl_events.id))
        .where(
            and(
                signupOwnerWhere(schema.pub_crawl_signups, session.user),
                eq(schema.pub_crawl_signups.payment_status, 'paid')
            )
        );

        const items = rows.map((t) => ({
            ...t,
            id: String(t.id),
            signup_id: {
                pub_crawl_event_id: {
                    name: t.event_name || ''
                }
            }
        }));

        const parsed = items.map((t) => pubCrawlTicketSchema.safeParse(t).data).filter((t): t is PubCrawlTicket => !!t);
        return parsed;
    } catch (error: unknown) {
        safeConsoleError(`[kroegentocht.actions.ts][getKroegentochtTickets] Failed to fetch tickets:`, error);
        throw new Error('Kon tickets niet ophalen');
    }
}

export type InitiateKroegentochtPaymentResult =
    | { success: true; checkoutUrl: string; error?: never }
    | { success: false; error: string; message?: string; errors?: Record<string, string[] | undefined> };

export async function initiateKroegentochtPayment(
    formData: unknown
): Promise<InitiateKroegentochtPaymentResult> {
    const { checkRateLimit } = await import('@/server/utils/ratelimit');
    const rateLimitResult = await checkRateLimit('kroegentocht-signup', 15, 600, 'Te veel aanmeldingen vanaf dit IP-adres. Probeer het over een kwartier opnieuw.');
    if (!rateLimitResult.success) return rateLimitResult;

    const parsed = pubCrawlSignupInputSchema.safeParse(formData);
    if (!parsed.success) {
        safeConsoleError('[kroegentocht-public.actions.ts][initiateKroegentochtPayment] Validation failed:', parsed.error.flatten());
        return { success: false, error: 'Ongeldige gegevens ingevuld.', errors: z.flattenError(parsed.error).fieldErrors };
    }

    if (parsed.data.website) {
        return { success: false, error: 'Spam gedetecteerd.' };
    }

    try {
        const events = await fetchPubCrawlEventsDb();
        const eventData = events.find((e) => e.id === Number(parsed.data.pub_crawl_event_id));

        if (!eventData) {
            return { success: false, error: 'Kroegentocht niet gevonden' };
        }

        const price = PUB_CRAWL_TICKET_PRICE_EUR;

        const baseUrl = await requireActionOrigin();

        const session = await getEnrichedSession();
        const userId = session?.user.id;

        const signupId = await createPubCrawlSignupDb({
            name: parsed.data.name,
            email: parsed.data.email ?? '',
            association: parsed.data.association,
            amount_tickets: parsed.data.amount_tickets,
            name_initials: parsed.data.name_initials,
            pub_crawl_event_id: Number(parsed.data.pub_crawl_event_id),
            payment_status: 'open',
            directus_relations: userId || null
        });

        const ticketsTable: { name: string; initial: string; qr_token: string }[] = [];
        let participantsData: { name: string, initial: string }[] = [];

        try {
            const parsedInitials = JSON.parse(parsed.data.name_initials) as unknown;
            participantsData = Array.isArray(parsedInitials)
                ? (parsedInitials as { name: string; initial: string }[])
                : [(parsedInitials as { name: string; initial: string })];
        } catch (error: unknown) {
            safeConsoleError('[kroegentocht.actions.ts][initiateKroegentochtPayment] Failed to parse participants data:', error);
            participantsData = [];
        }

        for (let i = 0; i < parsed.data.amount_tickets; i++) {
            const p = participantsData.at(i);
            ticketsTable.push({
                name: p?.name || parsed.data.name,
                initial: (p?.initial || p?.name || parsed.data.name).substring(0, 1).toUpperCase(),
                qr_token: crypto.randomUUID()
            });
        }
        await createPubCrawlTicketsDb(signupId, ticketsTable);

        return executeKroegentochtPaymentWithRollback(
            signupId,
            {
                amount: parsed.data.amount_tickets * price,
                description: `Kroegentocht Tickets (${parsed.data.amount_tickets}x)`,
                registrationId: signupId,
                registrationType: 'pub_crawl_signup',
                email: parsed.data.email ?? '',
                firstName: parsed.data.name,
                isContribution: false,
                redirectUrl: `${baseUrl}/kroegentocht/bevestiging?id=${signupId}`,
                webhookUrl: `${baseUrl}/api/finance/webhook/mollie`,
                idempotencyKey: `pub-crawl-${signupId}-${crypto.randomUUID()}`,
            },
            {
                requestPayment: (req) => financeApiClient.requestPayment(req),
                deleteTicketsBySignupId: deletePubCrawlTicketsBySignupIdDb,
                deleteSignup: deletePubCrawlSignupDb,
                onPaymentError: (paymentError) => {
                    safeConsoleError('[kroegentocht-public.actions.ts][initiateKroegentochtPayment] Payment initiation failed:', paymentError);
                },
                onRollbackError: (cleanupError) => {
                    safeConsoleError(`[kroegentocht-public.actions.ts][initiateKroegentochtPayment] Failed to delete signup ${signupId}:`, cleanupError);
                },
            }
        );
    } catch (error: unknown) {
        safeConsoleError('[kroegentocht-public.actions.ts][initiateKroegentochtPayment] Failed to initiate payment:', error);
        return { success: false, error: 'Er is een onverwachte fout opgetreden.' };
    }
}

