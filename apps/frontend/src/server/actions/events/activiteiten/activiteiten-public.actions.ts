'use server';

import { type Activiteit, type EventSignupForm } from '@salvemundi/validations/schema/activity.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import {
    getCachedPublicConversionStats,
    resolveActivitySignupCount,
} from '@/server/queries/activiteiten/public-conversion.queries';
import * as service from '@/server/services/activity-registration';

export async function getPublicActivitiesWithPast(): Promise<(Activiteit & { is_signed_up?: boolean })[]> {
    const session = await getEnrichedSession();
    const [events, conversionStats] = await Promise.all([
        service.getActivities(session?.user.email, { includePast: true, forPublicList: true }),
        getCachedPublicConversionStats(),
    ]);
    return events.map((event) => ({
        ...event,
        signup_count: resolveActivitySignupCount(event.id, conversionStats, event.signup_count),
    }));
}

export async function signupForActivity(data: EventSignupForm) {
    return service.signupForActivityForUser(data, await getEnrichedSession());
}
