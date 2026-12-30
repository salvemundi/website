'use server';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getTicketsForOwner } from '@/server/services/member-tickets';
import { type MemberTicket } from '@/server/internal/activiteiten/member-tickets.utils';

export async function getMyTickets(): Promise<MemberTicket[]> {
    const session = await getEnrichedSession();
    if (!session) return [];
    try { return await getTicketsForOwner(session.user); } catch { return []; }
}
