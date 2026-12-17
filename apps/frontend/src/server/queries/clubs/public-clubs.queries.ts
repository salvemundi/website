import 'server-only';
import { isActiveMember } from '@salvemundi/validations';
import { db } from '@/lib/database/db';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { safeConsoleError } from '@/server/utils/logger';
import { sanitizeClubsForViewer, type PublicClub } from './public-clubs.utils';

export interface PublicClubsResult {
    clubs: PublicClub[];
    isActiveMember: boolean;
}

export async function getPublicClubs(): Promise<PublicClubsResult> {
    const session = await getEnrichedSession();
    const isMember = isActiveMember(session?.user ?? null);

    try {
        const rows = await db.query.clubs.findMany({
            orderBy: (clubs, { asc }) => asc(clubs.name),
        });

        return {
            clubs: sanitizeClubsForViewer(rows, isMember),
            isActiveMember: isMember,
        };
    } catch (error: unknown) {
        safeConsoleError('[public-clubs.queries.ts][getPublicClubs] Failed to fetch clubs:', error);
        return {
            clubs: [],
            isActiveMember: isMember,
        };
    }
}
