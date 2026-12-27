import { z } from 'zod';
import { createSelectSchema } from 'drizzle-zod';
import { pub_crawl_events as pub_crawl_eventsTable, pub_crawl_signups as pub_crawl_signupsTable, pub_crawl_tickets as pub_crawl_ticketsTable } from '@salvemundi/db/schema';
export {
    PUB_CRAWL_ASSOCIATIONS,
    pubCrawlParticipantSchema,
    pubCrawlSignupFormSchema,
} from '../forms/pub-crawl.forms';
export type { PubCrawlParticipant, PubCrawlSignupForm } from '../forms/pub-crawl.forms';

const selectPubCrawlEventsSchema = createSelectSchema(pub_crawl_eventsTable);
const selectPubCrawlSignupsSchema = createSelectSchema(pub_crawl_signupsTable);
const selectPubCrawlTicketsSchema = createSelectSchema(pub_crawl_ticketsTable);

export const pubCrawlEventSchema = selectPubCrawlEventsSchema.extend({
    id: z.union([z.string(), z.number()]),
    name: z.string(),
    description: z.string().nullable().optional(),
    email: z.email().nullable().optional(),
    image: z.string().nullable().optional(),
    date: z.coerce.string().nullable().optional(),
    show: z.boolean().nullable().optional().default(true),
    disabled_message: z.string().nullable().optional(),
    price: z.coerce.number().optional().default(1),
    max_tickets_per_person: z.coerce.number().optional().default(10),
    whatsapp_community_url: z.url().nullable().optional(),
    google_sheet_id: z.string().nullable().optional(),
    groups: z.any().nullable().optional(),
});

export const pubCrawlSignupSchema = selectPubCrawlSignupsSchema.extend({
    id: z.union([z.string(), z.number()]).optional(),
    name: z.string().min(1, 'Naam is verplicht'),
    email: z.email('Ongeldig e-mailadres').optional().nullable().or(z.literal('')),
    association: z.string().min(1, 'Vereniging is verplicht'),
    amount_tickets: z.coerce.number().min(1).max(10),
    pub_crawl_event_id: z.union([z.string(), z.number()]),
    name_initials: z.string(),
    payment_status: z.enum(['open', 'paid', 'failed', 'canceled', 'expired']).default('open'),
    directus_relations: z.string().optional().nullable(),
    website: z.string().optional(),
    group_name: z.string().optional().nullable(),
});

export const pubCrawlSignupInputSchema = pubCrawlSignupSchema.partial({
    created_at: true,
    updated_at: true,
    is_member: true,
});

export const pubCrawlTicketSchema = selectPubCrawlTicketsSchema.extend({
    id: z.union([z.string(), z.number()]),
    signup_id: z.union([z.string(), z.number()]),
    name: z.string(),
    initial: z.string().length(1),
    qr_token: z.string(),
    checked_in: z.boolean().default(false),
    checked_in_at: z.string().nullable().optional(),
});

export type PubCrawlEvent = z.infer<typeof pubCrawlEventSchema>;
export type PubCrawlSignup = z.infer<typeof pubCrawlSignupSchema>;
export type PubCrawlTicket = z.infer<typeof pubCrawlTicketSchema>;

export const enrichedPubCrawlSignupSchema = pubCrawlSignupSchema.extend({
    pub_crawl_event_id: z.object({
        id: z.union([z.string(), z.number()]),
        name: z.string(),
        date: z.string().optional().nullable(),
        description: z.string().optional().nullable(),
        image: z.string().optional().nullable(),
        whatsapp_community_url: z.url().nullable().optional(),
    }),
    tickets: z.array(pubCrawlTicketSchema).optional().nullable(),
    amount_tickets: z.number(),
    created_at: z.union([z.string(), z.date()]).optional().nullable(),
    qr_token: z.string().optional().nullable(),
});
export type EnrichedPubCrawlSignup = z.infer<typeof enrichedPubCrawlSignupSchema>;