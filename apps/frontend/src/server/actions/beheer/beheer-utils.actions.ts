'use server';

import {
    requireBeheerFeature,
    resolveBeheerAccess,
    type BeheerAccessResult,
} from '@/server/auth/auth-utils';
import { type BeheerFeature } from '@/shared/lib/permissions-config';
import { safeConsoleError } from '@/server/utils/logger';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { revalidatePath, updateTag } from 'next/cache';
import { isAccEnvironment } from '@/lib/config/feature-flags';
import { logFrontendAction } from '@/server/utils/audit-logger';

const TOGGLEABLE_FEATURES: Record<string, BeheerFeature | undefined> = {
    '/reis': 'reis',
    '/kroegentocht': 'kroegentocht',
    '/merch': 'webshop',
    '/intro': 'intro',
    '/cobo': 'cobo',
};

export async function checkBeheerAccess(): Promise<BeheerAccessResult> {
    return resolveBeheerAccess();
}

export async function toggleFeatureFlag(
    routeMatch: string,
    name: string,
    defaultMessage: string,
    pathsToRevalidate: string[]
): Promise<{ success: boolean; show?: boolean; error?: string }> {
    if (isAccEnvironment()) {
        return { success: false, error: 'Op de acceptatie-omgeving staan alle modules altijd aan.' };
    }

    const featureKey = TOGGLEABLE_FEATURES[routeMatch];

    if (!featureKey) {
        throw new Error('Helaas, de zichtbaarheid van deze route kan niet worden aangepast.');
    }

    const { canToggleVisibility } = await requireBeheerFeature(featureKey);
    if (!canToggleVisibility) {
        throw new Error('Helaas, je kan de zichtbaarheid van deze pagina niet aanpassen.');
    }

    try {
        const rows = await db.select({
            id: schema.feature_flags.id,
            is_active: schema.feature_flags.is_active
        }).from(schema.feature_flags)
        .where(eq(schema.feature_flags.route_match, routeMatch))
        .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].is_active : true;
        const newStatus = !oldStatus;

        if (rows.length === 0) {
            await db.insert(schema.feature_flags).values({
                name,
                route_match: routeMatch,
                is_active: newStatus,
                message: defaultMessage
            });
        } else {
            await db.update(schema.feature_flags)
                .set({ is_active: newStatus })
                .where(eq(schema.feature_flags.id, rows[0].id));
        }

        try {
            const { getRedis } = await import('@/server/auth/redis-client');
            const { FLAGS_CACHE_KEY } = await import('@/lib/config/feature-flags');
            const redis = await getRedis();
            await redis.del(FLAGS_CACHE_KEY);
        } catch (error) {
            safeConsoleError('[beheer-utils.actions.ts][toggleFeatureFlag] Failed to delete redis cache:', error);
        }

        const { revalidateTag } = await import('next/cache');
        revalidateTag('feature_flags', 'max');
        revalidatePath('/', 'layout');
        for (const path of pathsToRevalidate) {
            revalidatePath(path);
        }

        await logFrontendAction({
            action: 'systeem.feature_flag.toggled',
            resource: {
                type: 'feature_flag',
                id: rows[0]?.id ? String(rows[0].id) : routeMatch,
                label: `${name} (${routeMatch})`,
            },
            before: { is_active: oldStatus },
            after: { is_active: newStatus },
            metadata: { route_match: routeMatch, name },
        });

        return { success: true, show: newStatus };
    } catch (error) {
        safeConsoleError(`[beheer-utils.actions.ts][toggleFeatureFlag] Failed for ${routeMatch}`, error);
        return { success: false, error: 'Kan zichtbaarheid niet aanpassen.' };
    }
}

export async function getFeatureFlagSettings(routeMatch: string): Promise<{
    show: boolean;
    disabled_message: string | null;
    canToggleVisibility: boolean;
}> {
    let canToggleVisibility = false;
    const featureKey = TOGGLEABLE_FEATURES[routeMatch];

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

    const rows = await db.select({ is_active: schema.feature_flags.is_active, message: schema.feature_flags.message })
        .from(schema.feature_flags)
        .where(eq(schema.feature_flags.route_match, routeMatch))
        .limit(1);

    return rows[0]
        ? { show: Boolean(rows[0].is_active), disabled_message: rows[0].message, canToggleVisibility }
        : { show: true, disabled_message: null, canToggleVisibility };
}

export async function revalidateUserCache(): Promise<void> {
    updateTag('user-enrichment');
}

export async function getModuleLayoutContext(routeMatch: string): Promise<{ canToggleVisibility: boolean }> {
    const flagConfig = await getFeatureFlagSettings(routeMatch);
    return {
        canToggleVisibility: flagConfig.canToggleVisibility
    };
}
