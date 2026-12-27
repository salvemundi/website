import { z } from 'zod';

export const PUB_CRAWL_ASSOCIATIONS = [
    'Salve Mundi',
    'Proxy',
    'Prick',
    'Young Financials',
    'Glow',
    'Socialis',
    'Topsy',
    'Watoto',
    'BGE',
    'FPSA',
    'Averroes',
    'Infermera',
    'Paramedisch',
    'Planck'
] as const;

export const pubCrawlParticipantSchema = z.object({
    name: z.string().min(1, 'Naam is verplicht'),
    initial: z.string().length(1, 'Voorletter achternaam is één letter'),
});

export const pubCrawlSignupFormSchema = z.object({
    email: z.email('Ongeldig e-mailadres'),
    association: z.string().min(1, 'Vereniging is verplicht'),
    amount_tickets: z.number().min(1, 'Minimaal 1 ticket').max(10, 'Maximaal 10 tickets'),
    participants: z.array(pubCrawlParticipantSchema).min(1),
    website: z.string().optional(),
    pub_crawl_event_id: z.union([z.string(), z.number()]),
});

export type PubCrawlParticipant = z.infer<typeof pubCrawlParticipantSchema>;
export type PubCrawlSignupForm = z.infer<typeof pubCrawlSignupFormSchema>;
