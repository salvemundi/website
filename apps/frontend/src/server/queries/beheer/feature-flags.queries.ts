import 'server-only';

import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { type BeheerFeature } from '@salvemundi/validations/permissions';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { updateTag } from 'next/cache';
import { isAccEnvironment } from '@/lib/config/feature-flags';

const TOGGLEABLE_FEATURES = new Map<string, BeheerFeature>([
    ['/reis', 'reis'],
    ['/kroegentocht', 'kroegentocht'],
    ['/merch', 'webshop'],
    ['/intro', 'intro'],
    ['/cobo', 'cobo'],
]);

export async function getFeatureFlagSettings(routeMatch: string): Promise<{
    show: boolean;
    disabled_message: string | null;
    canToggleVisibility: boolean;
}> {
    let canToggleVisibility = false;
    const featureKey = TOGGLEABLE_FEATURES.get(routeMatch);

    if (featureKey) {
        try {
            const access = await requireBeheerFeature(featureKey);
            canToggleVisibility = access.canToggleVisibility;
        } catch {
            canToggleVisibility = false;
        }
    }

    if (isAccEnvironment()) {
        return { show: true, disabled_message: null, canToggleVisibility };
    }

    const rows = await db
        .select({ is_active: schema.feature_flags.is_active, message: schema.feature_flags.message })
        .from(schema.feature_flags)
        .where(eq(schema.feature_flags.route_match, routeMatch))
        .limit(1);

    return rows[0]
        ? { show: Boolean(rows[0].is_active), disabled_message: rows[0].message, canToggleVisibility }
        : { show: true, disabled_message: null, canToggleVisibility };
}

export async function getCoboBeheerSettings(): Promise<{
    show: boolean;
    disabled_message: string | null;
    canToggleVisibility: boolean;
}> {
    return getFeatureFlagSettings('/cobo');
}

export async function revalidateUserCache(): Promise<void> {
    updateTag('user-enrichment');
}
