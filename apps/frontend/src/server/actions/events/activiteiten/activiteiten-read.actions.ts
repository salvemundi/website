'use server';

import { cache } from "react";
import { BeheerActivitySchema } from "@salvemundi/validations";
import { getActivitiesWithSignupCountsInternal } from "@/server/queries/activiteiten/beheer-activiteiten.queries";
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { safeConsoleError } from '@/server/utils/logger';

export const getBeheerActivities = cache(async (search?: string, filter: 'all' | 'upcoming' | 'past' = 'all') => {
    await requireBeheerFeature('activiteiten');

    try {
        const eventsWithCounts = await getActivitiesWithSignupCountsInternal(search, filter);
        return BeheerActivitySchema.array().parse(eventsWithCounts);
    } catch (error: unknown) {
        safeConsoleError(`[activities-read.actions.ts][getBeheerActivities] Failed to get activities:`, error);
        return [];
    }
});