'use server';

import 'server-only';
import { unstable_noStore as noStore } from 'next/cache';
import { isAccEnvironment } from '@/lib/config/feature-flags';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { toggleFeatureFlag } from '@/server/actions/beheer/beheer-utils.actions';
import { safeConsoleError } from '@/server/utils/logger';

export async function toggleKroegentochtVisibility(): Promise<{ success: boolean; show?: boolean; error?: string }> {
    return toggleFeatureFlag(
        '/kroegentocht',
        'Kroegentocht Inschrijving',
        'De kroegentocht-pagina is momenteel gesloten.',
        ['/beheer/kroegentocht'],
        { requireVisibilityPermission: false }
    );
}

export async function getKroegentochtSettings(): Promise<{ show: boolean }> {
    noStore();
    await requireBeheerFeature('kroegentocht');
    if (isAccEnvironment()) {
        return { show: true };
    }
    try {
        const rows = await db
            .select({
                is_active: schema.feature_flags.is_active,
            })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.route_match, '/kroegentocht'))
            .limit(1);

        const isVisible = rows.length > 0 ? !!rows[0].is_active : true;
        return { show: isVisible };
    } catch (error) {
        safeConsoleError(
            '[kroegentocht-settings.actions.ts][getKroegentochtSettings] Failed to fetch settings:',
            error
        );
        return { show: true };
    }
}
