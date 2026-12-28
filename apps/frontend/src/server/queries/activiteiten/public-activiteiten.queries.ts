import 'server-only';

import { type Activiteit } from '@salvemundi/validations/schema/activity.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import type { GetActivitiesOptions } from '@/server/queries/activiteiten/beheer-activiteiten.queries';
import * as service from '@/server/services/activity-registration';

function redactForAnonymous<T extends Activiteit>(activity: T, isLoggedIn: boolean): T {
    if (isLoggedIn) return activity;
    return {
        ...activity,
        description_logged_in: null,
    };
}

export async function getActivities(
    options?: GetActivitiesOptions
): Promise<(Activiteit & { is_signed_up?: boolean })[]> {
    const session = await getEnrichedSession();
    const isLoggedIn = Boolean(session?.user);
    const activities = await service.getActivities(session?.user.email, options);
    return activities.map((activity) => redactForAnonymous(activity, isLoggedIn));
}

export async function getActivityById(id: string): Promise<Activiteit | null> {
    const [activity, session] = await Promise.all([
        service.getActivityById(id),
        getEnrichedSession(),
    ]);
    if (!activity) return null;
    return redactForAnonymous(activity, Boolean(session?.user));
}

export async function getActivityBySlug(slug: string): Promise<Activiteit | null> {
    const [activity, session] = await Promise.all([
        service.getActivityBySlug(slug),
        getEnrichedSession(),
    ]);
    if (!activity) return null;
    return redactForAnonymous(activity, Boolean(session?.user));
}

export async function getActivitySignupCount(eventId: number): Promise<number> {
    return service.getActivitySignupCount(eventId);
}

export async function checkUserSignupStatus(
    eventId: number
): Promise<Awaited<ReturnType<typeof service.checkUserSignupStatus>>> {
    const session = await getEnrichedSession();
    if (!session?.user.email) {
        return { isSignedUp: false };
    }
    return service.checkUserSignupStatus(eventId, session.user.email, session.user.id);
}
