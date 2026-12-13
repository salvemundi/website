'use server';

import { type Activiteit, type EventSignupForm } from '@salvemundi/validations/schema/activity.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import type { GetActivitiesOptions } from '@/server/queries/activiteiten/beheer-activiteiten.queries';
import * as service from '@/server/services/activity-registration';

export async function getActivities(
    options?: GetActivitiesOptions
): Promise<(Activiteit & { is_signed_up?: boolean })[]> {
    const session = await getEnrichedSession();
    return service.getActivities(session?.user.email, options);
}
export async function getPublicActivitiesWithPast(): Promise<(Activiteit & { is_signed_up?: boolean })[]> {
    const session = await getEnrichedSession();
    return service.getActivities(session?.user.email, { includePast: true, forPublicList: true });
}
export async function getActivityById(id: string) { return service.getActivityById(id); }
export async function getActivityBySlug(slug: string) { return service.getActivityBySlug(slug); }
export async function getActivitySignupCount(eventId: number) { return service.getActivitySignupCount(eventId); }
export async function checkUserSignupStatus(
    eventId: number
): Promise<Awaited<ReturnType<typeof service.checkUserSignupStatus>>> {
    const session = await getEnrichedSession();
    if (!session?.user.email) {
        return { isSignedUp: false };
    }
    return service.checkUserSignupStatus(eventId, session.user.email, session.user.id);
}
export async function signupForActivity(data: EventSignupForm) {
    return service.signupForActivityForUser(data, await getEnrichedSession());
}
