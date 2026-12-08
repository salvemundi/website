'use server';

import {
    requireBeheerFeature,
    resolveBeheerAccess,
    type BeheerAccessResult,
} from '@/server/auth/auth-utils';
import { type BeheerFeature } from '@/shared/lib/permissions-config';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { revalidatePath, revalidateTag, updateTag } from 'next/cache';
import { FLAGS_CACHE_KEY, isAccEnvironment } from '@/lib/config/feature-flags';

const TOGGLEABLE_FEATURES: Record<string, BeheerFeature | undefined> = {
    '/reis': 'reis',
    '/kroegentocht': 'kroegentocht',
    '/merch': 'webshop',
    '/intro': 'intro',
    '/cobo': 'cobo',
};

interface ToggleFeatureFlagInput {
    routeMatch: string;
    name: string;
    defaultMessage: string;
    pathsToRevalidate: string[];
    requireVisibilityPermission: boolean;
}

type ToggleFeatureFlagResult = { success: boolean; show?: boolean; error?: string };

const featureFlagExecutors = new Map<
    BeheerFeature,
    (input: ToggleFeatureFlagInput) => Promise<ToggleFeatureFlagResult>
>();

function getFeatureFlagExecutor(
    feature: BeheerFeature
): (input: ToggleFeatureFlagInput) => Promise<ToggleFeatureFlagResult> {
    const existing = featureFlagExecutors.get(feature);
    if (existing) return existing;

    const executor = withBeheerAction<ToggleFeatureFlagInput, ToggleFeatureFlagInput, ToggleFeatureFlagResult>({
        actionName: `beheer-utils.toggleFeatureFlag.${feature}`,
        feature,
        fallbackErrorMessage: 'Kan zichtbaarheid niet aanpassen.',
        audit: { action: 'systeem.feature_flag.toggled' },
        handler: async (
            { routeMatch, name, defaultMessage, pathsToRevalidate, requireVisibilityPermission },
            ctx
        ): Promise<ToggleFeatureFlagResult> => {
            if (isAccEnvironment()) {
                return { success: false, error: 'Op de acceptatie-omgeving staan alle modules altijd aan.' };
            }

            if (requireVisibilityPermission && !ctx.canToggleVisibility) {
                return { success: false, error: 'Helaas, je kan de zichtbaarheid van deze pagina niet aanpassen.' };
            }

            const rows = await db
                .select({
                    id: schema.feature_flags.id,
                    is_active: schema.feature_flags.is_active,
                })
                .from(schema.feature_flags)
                .where(eq(schema.feature_flags.route_match, routeMatch))
                .limit(1);

            const oldStatus = rows.length > 0 ? !!rows[0].is_active : true;
            const newStatus = !oldStatus;

            if (rows.length === 0) {
                await db.insert(schema.feature_flags).values({
                    name,
                    route_match: routeMatch,
                    is_active: newStatus,
                    message: defaultMessage,
                });
            } else {
                await db
                    .update(schema.feature_flags)
                    .set({ is_active: newStatus })
                    .where(eq(schema.feature_flags.id, rows[0].id));
            }

            try {
                const { getRedis } = await import('@/server/auth/redis-client');
                const redis = await getRedis();
                await redis.del(FLAGS_CACHE_KEY);
            } catch (error) {
                safeConsoleError('[beheer-utils.actions.ts][toggleFeatureFlag] Failed to delete redis cache:', error);
            }

            revalidateTag('feature_flags', 'max');
            revalidatePath('/', 'layout');
            for (const path of pathsToRevalidate) {
                revalidatePath(path);
            }

            ctx.setAudit({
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
        },
    });

    featureFlagExecutors.set(feature, executor);
    return executor;
}

export async function checkBeheerAccess(): Promise<BeheerAccessResult> {
    return resolveBeheerAccess();
}

export async function toggleFeatureFlag(
    routeMatch: string,
    name: string,
    defaultMessage: string,
    pathsToRevalidate: string[],
    options?: { requireVisibilityPermission?: boolean }
): Promise<ToggleFeatureFlagResult> {
    const featureKey = TOGGLEABLE_FEATURES[routeMatch];
    if (!featureKey) {
        return { success: false, error: 'Helaas, de zichtbaarheid van deze route kan niet worden aangepast.' };
    }

    return getFeatureFlagExecutor(featureKey)({
        routeMatch,
        name,
        defaultMessage,
        pathsToRevalidate,
        requireVisibilityPermission: options?.requireVisibilityPermission ?? true,
    });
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
