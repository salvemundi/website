'use server';

import 'server-only';
import { z } from 'zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { isIctMember } from '@/shared/lib/permissions';
import {
    getDefaultWrappedYear,
    getSamuWrappedStatsInternal,
    isSamuWrappedEnabledInternal,
    wasUserMemberInYearInternal
} from '@/server/queries/wrapped/samu-wrapped.queries';
import { type SamuWrappedResult } from '@/lib/wrapped/samu-wrapped.types';
import { isActiveMember } from '@salvemundi/validations';
import { safeConsoleError } from '@/server/utils/logger';

function parseWrappedYear(rawYear: unknown): number {
    const currentYear = new Date().getFullYear();
    const schema = z.coerce.number().int().min(2020).max(currentYear);
    const parsed = schema.safeParse(rawYear);
    return parsed.success ? parsed.data : getDefaultWrappedYear();
}

/**
 * Wrapped-banner op /profiel is zichtbaar voor leden (actief of verlopen) als de flag actief is.
 * Niet-leden (membership_status = 'none') zien de banner niet; ICT altijd.
 * Gebruikt sessie-commissies + gecachede flag (0 DB-queries op warme cache).
 */
export async function getSamuWrappedVisible(): Promise<boolean> {
    try {
        const session = await getEnrichedSession();
        const user = session?.user;
        if (!user) return false;

        if (isIctMember(user.committees)) return true;
        if ((user.membership_status ?? 'none') === 'none') return false;

        return await isSamuWrappedEnabledInternal();
    } catch (error) {
        safeConsoleError('[samu-wrapped.actions.ts][getSamuWrappedVisible] failed:', error);
        return false;
    }
}

export async function getMySamuWrapped(year?: unknown): Promise<SamuWrappedResult> {
    const session = await getEnrichedSession();
    const user = session?.user;
    if (!user?.id || !user.email) return { status: 'unavailable' };

    const isIct = isIctMember(user.committees);
    const targetYear = parseWrappedYear(year);

    try {
        const enabled = isIct || (await isSamuWrappedEnabledInternal());
        if (!enabled) return { status: 'unavailable' };

        if (!isActiveMember(user)) {
            const wasMemberInYear = await wasUserMemberInYearInternal(user.id, targetYear);
            if (user.membership_status === 'expired' || wasMemberInYear) {
                return { status: 'membership_expired', year: targetYear, wasMemberInYear };
            }
            return { status: 'not_member' };
        }

        const fromSession = (typeof user.name === 'string' ? user.name : '').trim().split(/[\s.@]/)[0] ?? '';
        const firstName = fromSession ? fromSession.charAt(0).toUpperCase() + fromSession.slice(1) : "Samu'er";
        const stats = await getSamuWrappedStatsInternal({ id: user.id, email: user.email, firstName }, targetYear);
        return { status: 'ok', stats };
    } catch (error) {
        safeConsoleError('[samu-wrapped.actions.ts][getMySamuWrapped] failed:', {
            userId: user.id,
            targetYear,
            error
        });
        return { status: 'error' };
    }
}
