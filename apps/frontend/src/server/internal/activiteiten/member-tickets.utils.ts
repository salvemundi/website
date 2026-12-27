import { type EventSignup } from '@salvemundi/validations/schema/activity.zod';
import { type EnrichedPubCrawlSignup } from '@/server/internal/kroegentocht/kroegentocht-types';

const PAID_STATUSES = new Set(['paid', 'confirmed', 'completed']);

export interface EventTicketInput extends EventSignup {
    event?: {
        id?: number | null;
        name?: string | null;
        event_date?: string | null;
        event_time?: string | null;
        location?: string | null;
    } | null;
}

export interface TripTicketRow {
    id: number;
    status: string | null;
    created_at: string | Date | null;
    first_name: string | null;
    last_name: string | null;
    trip_id: number | null;
    trip_name: string | null;
    trip_event_date: string | null;
}

export interface MemberTicketEventInfo {
    id?: number;
    name?: string;
    event_date?: string;
    location?: string;
}

export type MemberTicket =
    | (Omit<EventTicketInput, 'event_id' | 'participant_name'> & {
        id: number;
        date_created?: string;
        type: 'event';
        qr_token: string | null;
        participant_name?: string;
        group_name?: null;
        event_id: MemberTicketEventInfo;
    })
    | (EnrichedPubCrawlSignup & {
        id: number;
        signup_id: number;
        date_created?: string;
        type: 'pub_crawl';
        qr_token: string | null;
        participant_name?: string;
        group_name: string | null;
        event_id: MemberTicketEventInfo;
    })
    | (TripTicketRow & {
        id: number;
        date_created?: string;
        type: 'trip';
        qr_token: null;
        participant_name?: string;
        group_name?: null;
        event_id: MemberTicketEventInfo;
    });

function formatParticipantName(name?: string | null, initial?: string | null, fallback?: string | null): string | undefined {
    const formatted = [name?.trim(), initial?.trim() ? `${initial.trim().replace(/\.$/, '')}.` : '']
        .filter(Boolean)
        .join(' ')
        .trim();
    return formatted || fallback?.trim() || undefined;
}

export function buildMemberTickets(
    eventSignups: EventTicketInput[],
    pubCrawlSignups: EnrichedPubCrawlSignup[],
    tripSignups: TripTicketRow[]
): MemberTicket[] {
    const formattedPubCrawl: MemberTicket[] = pubCrawlSignups
        .filter((s) => PAID_STATUSES.has(s.payment_status))
        .flatMap((s) => {
            const baseEventInfo: MemberTicketEventInfo = {
                name: s.pub_crawl_event_id.name || undefined,
                event_date: s.pub_crawl_event_id.date ? String(s.pub_crawl_event_id.date) : undefined,
                location: s.group_name ? `Groep ${s.group_name}` : undefined,
            };
            const dateCreated = s.created_at ? String(s.created_at) : undefined;
            const signupId = Number(s.id);

            if (s.tickets && s.tickets.length > 0) {
                return s.tickets.map((ticket) => ({
                    ...s,
                    id: Number(ticket.id),
                    signup_id: signupId,
                    date_created: dateCreated,
                    type: 'pub_crawl' as const,
                    qr_token: ticket.qr_token || null,
                    group_name: s.group_name ?? null,
                    participant_name: formatParticipantName(ticket.name, ticket.initial, s.name),
                    event_id: baseEventInfo,
                }));
            }

            return [{
                ...s,
                id: signupId,
                signup_id: signupId,
                date_created: dateCreated,
                type: 'pub_crawl' as const,
                qr_token: null,
                group_name: s.group_name ?? null,
                participant_name: s.name || undefined,
                event_id: baseEventInfo,
            }];
        });

    const formattedEvents: MemberTicket[] = eventSignups
        .filter((s) => PAID_STATUSES.has(s.payment_status ?? ''))
        .map((s) => ({
            ...s,
            id: Number(s.id),
            date_created: s.created_at ? String(s.created_at) : undefined,
            type: 'event' as const,
            qr_token: s.qr_token || null,
            participant_name: s.participant_name || undefined,
            group_name: null,
            event_id: {
                name: s.event?.name || undefined,
                event_date: s.event?.event_date ? String(s.event.event_date) : undefined,
                location: s.event?.location || undefined,
            },
        }));

    const formattedTrips: MemberTicket[] = tripSignups.map((s) => ({
        ...s,
        id: Number(s.id),
        date_created: s.created_at ? String(s.created_at) : undefined,
        event_id: {
            id: s.trip_id ?? undefined,
            name: s.trip_name || undefined,
            event_date: s.trip_event_date || undefined,
            location: undefined,
        },
        type: 'trip' as const,
        qr_token: null,
        group_name: null,
        participant_name: `${s.first_name || ''} ${s.last_name || ''}`.trim() || undefined,
    }));

    return [...formattedEvents, ...formattedPubCrawl, ...formattedTrips].sort((a, b) => {
        const dateA = a.date_created ? new Date(a.date_created).getTime() : 0;
        const dateB = b.date_created ? new Date(b.date_created).getTime() : 0;
        return dateB - dateA;
    });
}
