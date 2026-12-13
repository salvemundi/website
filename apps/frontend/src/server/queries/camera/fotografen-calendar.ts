import 'server-only';

import { PHOTOGRAPHER_CALENDAR_SCOPE, generateCalendarToken } from '@/server/auth/calendar-token';
import { getCameraTeamMemberByUserIdDb } from '@/server/queries/camera/beheer-camera.queries';
import { safeConsoleError } from '@/server/utils/logger';

/** Agenda-token voor de fotografen-feed, alleen voor leden van het Camera-team. */
export async function getPhotographerCalendarToken(user: { id: string; email?: string | null } | null | undefined): Promise<string | null> {
    if (!user?.email) return null;
    try {
        const member = await getCameraTeamMemberByUserIdDb(user.id);
        if (!member) return null;
        return generateCalendarToken(user.email, PHOTOGRAPHER_CALENDAR_SCOPE) || null;
    } catch (error) {
        safeConsoleError('[fotografen-calendar.ts][getPhotographerCalendarToken] Error:', error);
        return null;
    }
}
