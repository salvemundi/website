import 'server-only';

import { cookies } from 'next/headers';
import { unstable_cache as cacheTag, unstable_noStore as noStore } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { pubCrawlEventSchema, type PubCrawlEvent } from '@salvemundi/validations/schema/pub-crawl.zod';
import { fetchPubCrawlEventsDb } from '@/server/internal/kroegentocht/kroegentocht-event-db.utils';
import {
    TICKET_COOKIE_NAME,
    decodeTicketCookie,
    fetchSignupTicketInfo,
} from '@/server/internal/kroegentocht/kroegentocht-ticket-access.utils';
import { safeConsoleError } from '@/server/utils/logger';

export interface MyKroegTickets {
    signupId: number;
    eventName: string;
    whatsappUrl: string | null;
    pdfUrl: string;
    names: string[];
}

export function toPublicKroegTickets(
    info: NonNullable<Awaited<ReturnType<typeof fetchSignupTicketInfo>>>
): MyKroegTickets {
    return {
        signupId: info.signupId,
        eventName: info.eventName,
        whatsappUrl: info.whatsappUrl,
        pdfUrl: `/api/kroegentocht/tickets/${info.signupId}`,
        names: info.tickets.map((t) => `${t.name} ${t.initial ? `${t.initial}.` : ''}`.trim())
    };
}

export async function getKroegentochtEvent(): Promise<PubCrawlEvent | null> {
    return await cacheTag(
        async () => {
            const { toLocalISOString } = await import('@/lib/utils/date-utils');
            const today = toLocalISOString(new Date()) as string;

            const events = await fetchPubCrawlEventsDb();
            const nearestEvents = [...events].sort((a, b) => {
                const dateA = a.date ? new Date(a.date).getTime() : 0;
                const dateB = b.date ? new Date(b.date).getTime() : 0;
                return dateA - dateB;
            });

            const event = nearestEvents.find((e) => (e.date ?? '') >= today);

            if (!event) {
                return null;
            }

            if (!event.email) event.email = 'feest@salvemundi.nl';
            event.price = 1;
            event.max_tickets_per_person = 10;

            const parsed = pubCrawlEventSchema.safeParse(event);
            if (!parsed.success) {
                safeConsoleError('[public-kroegentocht.queries.ts][getKroegentochtEvent] Validation failed:', parsed.error.format());
                return null;
            }
            return parsed.data;
        },
        ['kroegentocht-active-event'],
        {
            tags: ['kroegentocht-event', 'kroegentocht-events'],
            revalidate: 3600
        }
    )();
}

const scannerKey = (eventId: number) => `kroegentocht-scanner:event:${eventId}`;

export async function getPubCrawlScanner(eventId: number): Promise<{ name: string; groups: string[] } | null> {
    noStore();
    if (!Number.isSafeInteger(eventId) || eventId < 1) return null;
    const flags = await db
        .select()
        .from(schema.feature_flags)
        .where(eq(schema.feature_flags.route_match, scannerKey(eventId)))
        .limit(1);
    const flag = flags.at(0);
    if (!flag?.is_active) return null;

    const events = await db
        .select({ name: schema.pub_crawl_events.name, groups: schema.pub_crawl_events.groups })
        .from(schema.pub_crawl_events)
        .where(eq(schema.pub_crawl_events.id, eventId))
        .limit(1);
    const event = events.at(0);
    if (!event) return null;

    const groups = (Array.isArray(event.groups) ? event.groups : [])
        .map((group: unknown) => {
            if (typeof group === 'string') return group;
            if (group && typeof group === 'object' && 'name' in group && typeof group.name === 'string') return group.name;
            return '';
        })
        .filter(Boolean);

    return { name: event.name, groups };
}

export async function getMyKroegentochtTickets(): Promise<MyKroegTickets[]> {
    try {
        const jar = await cookies();
        const ids = decodeTicketCookie(jar.get(TICKET_COOKIE_NAME)?.value);
        const infos = await Promise.all(ids.map((id) => fetchSignupTicketInfo(id)));
        return infos.filter((i): i is NonNullable<typeof i> => i !== null).map(toPublicKroegTickets).reverse();
    } catch (error: unknown) {
        safeConsoleError('[public-kroegentocht.queries.ts][getMyKroegentochtTickets]', error);
        return [];
    }
}
