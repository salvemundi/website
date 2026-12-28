import 'server-only';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import { fetchTripSignupByIdDb } from '@/server/internal/reis/reis-signup-db.utils';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { timingSafeCompare } from '@salvemundi/validations/security';

export type ValidateTripSignupAccessResult =
    | { authorized: true; signup: TripSignup; viaToken: boolean }
    | { authorized: false; error: string; signup?: undefined };

export async function validateTripSignupAccess(
    signupId: number,
    token?: string
): Promise<ValidateTripSignupAccessResult> {
    try {
        const [session, signup] = await Promise.all([
            getEnrichedSession(),
            fetchTripSignupByIdDb(signupId),
        ]);

        if (!signup) {
            return { authorized: false, error: 'Aanmelding niet gevonden.' };
        }

        if (timingSafeCompare(signup.access_token, token)) {
            return { authorized: true, signup, viaToken: true };
        }

        if (session?.user.id && signup.directus_relations === session.user.id) {
            return { authorized: true, signup, viaToken: false };
        }

        return { authorized: false, error: 'Geen toegang. Log in of gebruik de link uit de e-mail.' };
    } catch {
        return { authorized: false, error: 'Interne fout bij autorisatie check.' };
    }
}
