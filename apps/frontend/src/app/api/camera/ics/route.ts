import { NextRequest, NextResponse } from 'next/server';
import { PHOTOGRAPHER_CALENDAR_SCOPE, verifyCalendarToken } from '@/server/auth/calendar-token';
import { buildIcsResponse } from '@/lib/utils/ics';
import { safeConsoleError } from '@/server/utils/logger';
import { checkRateLimit } from '@/server/utils/ratelimit';
import { resolveRequestOrigin } from '@/server/utils/request-utils';
import {
    getCameraTeamMemberByUserIdDb,
    getPhotographerFeedDb,
    getUserIdByEmailDb,
} from '@/server/queries/camera/beheer-camera.queries';

export const runtime = 'nodejs';

const CALENDAR_NAME = 'Salve Mundi Fotograferen';

/**
 * Persoonlijke agenda-feed voor fotografen: alle goedgekeurde camera-aanvragen waarop
 * de eigenaar van het token als fotograaf is ingepland. Werkt alleen met een token
 * (agenda-apps sturen geen sessie mee) en alleen voor leden van het Camera-team.
 */
export async function GET(request: NextRequest) {
    try {
        try {
            const rateLimitResult = await checkRateLimit('camera-ics-feed', 120, 60, 'Te veel verzoeken. Probeer het over een minuut opnieuw.');
            if (!rateLimitResult.success) {
                return new NextResponse('Too Many Requests', { status: 429 });
            }
        } catch (rlError) {
            safeConsoleError('[api/camera/ics/route.ts][GET] Rate limit check failed open:', rlError);
        }

        const { searchParams } = new URL(request.url);
        const token = searchParams.get('token') ?? '';
        const download = searchParams.get('download') === '1';

        const verified = verifyCalendarToken(token, PHOTOGRAPHER_CALENDAR_SCOPE);
        if (!verified) {
            return new NextResponse('Ongeldige agenda-link', { status: 401 });
        }

        const userId = await getUserIdByEmailDb(verified.email);
        const member = userId ? await getCameraTeamMemberByUserIdDb(userId) : null;
        const items = member && userId ? await getPhotographerFeedDb(userId) : [];
        const origin = resolveRequestOrigin(request);

        const events = items.map((item) => {
            const description: string[] = ['Je bent ingepland als fotograaf.'];
            description.push(`Aangevraagd door: ${item.requester_name}`);
            if (item.note) description.push(`Opmerking aanvrager: ${item.note}`);
            if (item.note_admin) description.push(`Opmerking beheer: ${item.note_admin}`);
            if (item.event_id) description.push(`Activiteit: ${origin}/activiteiten/${item.event_id}`);
            description.push(`Fotografen-beheer: ${origin}/beheer/camera`);

            return {
                uid: `salve-mundi-fotograaf-${item.id}`,
                title: `📷 ${item.event_name}`,
                description: description.join('\n'),
                location: item.location,
                date: item.start_date,
                endDate: item.end_date,
                timeStart: item.start_time,
                timeEnd: item.end_time,
            };
        });

        return buildIcsResponse(events, CALENDAR_NAME, {
            filename: 'salve-mundi-fotograferen.ics',
            cacheControl: 'private',
            download,
        });
    } catch (error: unknown) {
        safeConsoleError('[api/camera/ics/route.ts][GET] Failed to build photographer ICS feed:', error);
        return new NextResponse('Kon agenda niet ophalen', { status: 500 });
    }
}
