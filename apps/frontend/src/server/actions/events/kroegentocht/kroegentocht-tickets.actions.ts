'use server';

import { cookies } from 'next/headers';
import { z } from 'zod';
import { safeConsoleError } from '@/server/utils/logger';
import { checkRateLimit } from '@/server/utils/ratelimit';
import {
    TICKET_COOKIE_MAX_AGE,
    TICKET_COOKIE_NAME,
    decodeTicketCookie,
    encodeTicketCookie,
    fetchSignupTicketInfo,
    isPaidSignupForToken
} from '@/server/internal/kroegentocht/kroegentocht-ticket-access.utils';
import {
    toPublicKroegTickets,
    type MyKroegTickets,
} from '@/server/queries/kroegentocht/public-kroegentocht.queries';

export type { MyKroegTickets };

const claimTicketsSchema = z.object({
    signupId: z.number().int().positive(),
    token: z.string().trim().min(1).max(255),
});

export async function claimKroegentochtTickets(
    signupId: number,
    token: string
): Promise<{ status: 'ok'; tickets: MyKroegTickets } | { status: 'pending' | 'invalid' }> {
    try {
        const rateLimitResult = await checkRateLimit('kroegentocht-claim', 20, 60, 'Te veel verzoeken.');
        if (!rateLimitResult.success) {
            return { status: 'invalid' };
        }

        const parsed = claimTicketsSchema.safeParse({ signupId, token });
        if (!parsed.success) {
            return { status: 'invalid' };
        }

        if (!(await isPaidSignupForToken(parsed.data.signupId, parsed.data.token))) {
            return { status: 'pending' };
        }
        const info = await fetchSignupTicketInfo(parsed.data.signupId);
        if (!info) return { status: 'pending' };

        const jar = await cookies();
        const existing = decodeTicketCookie(jar.get(TICKET_COOKIE_NAME)?.value);
        jar.set(TICKET_COOKIE_NAME, encodeTicketCookie([...existing, parsed.data.signupId]), {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            path: '/',
            maxAge: TICKET_COOKIE_MAX_AGE
        });

        return { status: 'ok', tickets: toPublicKroegTickets(info) };
    } catch (error: unknown) {
        safeConsoleError('[kroegentocht-tickets.actions.ts][claimKroegentochtTickets]', error);
        return { status: 'invalid' };
    }
}
