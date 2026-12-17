'use server';

import { type Activiteit, type EventSignupForm } from '@salvemundi/validations/schema/activity.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import * as service from '@/server/services/activity-registration';

export async function getPublicActivitiesWithPast(): Promise<(Activiteit & { is_signed_up?: boolean })[]> {
    const session = await getEnrichedSession();
    return service.getActivities(session?.user.email, { includePast: true, forPublicList: true });
}

export async function signupForActivity(data: EventSignupForm) {
    return service.signupForActivityForUser(data, await getEnrichedSession());
}
