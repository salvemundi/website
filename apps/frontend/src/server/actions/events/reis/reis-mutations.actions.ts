'use server';

import 'server-only';
import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import {
    reisSignupFormSchema,
    type ReisSignupForm,
} from '@salvemundi/validations/schema/trip.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { safeConsoleError } from '@/shared/lib/logger';
import {
    countActiveTripParticipantsDb,
    hasActiveTripSignupDb,
    insertTripSignupDb,
} from '@/server/internal/reis/reis-signup-db.utils';
import { fetchUserCommitteesDb, type Committee } from '@/server/internal/leden/leden-db.utils';
import { getRedis } from '@/server/auth/redis-client';
import { normalizeDate } from '@/lib/utils/date-utils';
import { getReisSiteSettings, getUpcomingTrips } from '@/server/queries/reis/public-reis.queries';
import { COMMITTEES } from '@salvemundi/validations/permissions';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
`;

const getInternalToken = (): string | null => {
    const token = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    return token || null;
};

export async function createTripSignup(
    data: ReisSignupForm,
    tripId: number
): Promise<{ success: boolean; message?: string }> {
    const { checkRateLimit } = await import('@/server/utils/ratelimit');
    const rateLimitResult = await checkRateLimit(
        'trip-signup',
        10,
        600,
        'Te veel aanmeldingen vanaf dit IP-adres. Probeer het over een kwartier opnieuw.'
    );
    if (!rateLimitResult.success) return rateLimitResult;

    const normalizedInput: ReisSignupForm = {
        ...data,
        date_of_birth: normalizeDate(data.date_of_birth) || data.date_of_birth,
    };

    const parsed = reisSignupFormSchema.safeParse(normalizedInput);
    if (!parsed.success) {
        return { success: false, message: 'Ongeldige invoer. Controleer de velden en probeer het opnieuw.' };
    }

    if (parsed.data.website) {
        return { success: false, message: 'Spam gedetecteerd.' };
    }

    const session = await getEnrichedSession();
    const userId = session?.user.id;
    const normalizedEmail = parsed.data.email.trim().toLowerCase();

    const [alreadySignedUp, siteSettings, trips] = await Promise.all([
        hasActiveTripSignupDb(tripId, { userId, email: normalizedEmail }),
        getReisSiteSettings(),
        getUpcomingTrips(),
    ]);

    const isReisEnabled = siteSettings?.show ?? true;
    if (!isReisEnabled) {
        return { success: false, message: 'Inschrijvingen voor de reis zijn momenteel gesloten.' };
    }

    if (alreadySignedUp) {
        return { success: false, message: 'Je bent al aangemeld voor deze reis.' };
    }

    const targetTrip = trips.find((t) => t.id === tripId);
    if (!targetTrip) {
        return { success: false, message: 'Reis niet gevonden.' };
    }

    const now = new Date();
    const registrationStartDate = targetTrip.registration_start_date
        ? new Date(targetTrip.registration_start_date)
        : null;
    const isRegistrationDateReached = Boolean(registrationStartDate && now >= registrationStartDate);
    const canSignUp = (targetTrip.registration_open || isRegistrationDateReached) && !targetTrip.allow_final_payments;

    if (!canSignUp) {
        if (targetTrip.allow_final_payments) {
            return {
                success: false,
                message: 'De inschrijving voor deze reis is gesloten omdat de betalingsfase is begonnen.',
            };
        }
        const dateText = registrationStartDate ? ` op ${registrationStartDate.toLocaleString('nl-NL')}` : '';
        return { success: false, message: `De inschrijving voor deze reis is nog niet geopend${dateText}.` };
    }

    const userCommittees = userId ? await fetchUserCommitteesDb(userId) : [];
    const isReisCommitteeMember = userCommittees.some((c: Committee) => c.azure_group_id === COMMITTEES.REIS);

    const redis = await getRedis();
    const lockKey = `lock:trip:${tripId}:signup`;
    const lockToken = randomUUID();
    let lockAcquired = false;

    for (let i = 0; i < 10; i++) {
        const result = await redis.set(lockKey, lockToken, 'PX', 10000, 'NX');
        if (result === 'OK') {
            lockAcquired = true;
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 300));
    }

    if (!lockAcquired) {
        return {
            success: false,
            message: 'De server is momenteel erg druk. Probeer het over een paar seconden opnieuw.',
        };
    }

    try {
        const [lockedAlreadySignedUp, lockedParticipantsCount, lockedSiteSettings, lockedTrips] = await Promise.all([
            hasActiveTripSignupDb(tripId, { userId, email: normalizedEmail }),
            countActiveTripParticipantsDb(tripId),
            getReisSiteSettings(),
            getUpcomingTrips(),
        ]);

        if (!(lockedSiteSettings?.show ?? true)) {
            return { success: false, message: 'Inschrijvingen voor de reis zijn momenteel gesloten.' };
        }

        if (lockedAlreadySignedUp) {
            return { success: false, message: 'Je bent al aangemeld voor deze reis.' };
        }

        const lockedTrip = lockedTrips.find((t) => t.id === tripId);
        if (!lockedTrip) {
            return { success: false, message: 'Reis niet gevonden.' };
        }

        const lockedNow = new Date();
        const lockedRegStart = lockedTrip.registration_start_date
            ? new Date(lockedTrip.registration_start_date)
            : null;
        const lockedRegReached = Boolean(lockedRegStart && lockedNow >= lockedRegStart);
        const lockedCanSignUp = (lockedTrip.registration_open || lockedRegReached) && !lockedTrip.allow_final_payments;

        if (!lockedCanSignUp) {
            return { success: false, message: 'De inschrijving voor deze reis is momenteel niet geopend.' };
        }

        const shouldBeWaitlisted = lockedTrip.max_participants
            ? lockedParticipantsCount >= lockedTrip.max_participants
            : false;

        const payload = {
            trip_id: Number(tripId),
            first_name: parsed.data.first_name,
            last_name: parsed.data.last_name,
            email: normalizedEmail,
            phone_number: parsed.data.phone_number,
            date_of_birth: parsed.data.date_of_birth,
            terms_accepted: parsed.data.terms_accepted,
            directus_relations: userId || null,
            status: shouldBeWaitlisted ? ('waitlist' as const) : ('registered' as const),
            role: isReisCommitteeMember ? ('crew' as const) : ('participant' as const),
            deposit_paid: false,
            full_payment_paid: false,
            access_token: randomUUID(),
            created_at: new Date().toISOString(),
        };

        let signupId: number | null;
        try {
            signupId = await insertTripSignupDb(payload);
        } catch (error: unknown) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            if ((typedError as { code?: string }).code === '23505') {
                return { success: false, message: 'Je bent al aangemeld voor deze reis.' };
            }
            throw error;
        }

        if (!signupId) throw new Error('Database insert failed');

        revalidatePath('/reis');
        revalidatePath('/beheer/reis');

        const statusDisplay = payload.status === 'waitlist' ? 'Wachtlijst' : 'Geregistreerd (Beoordeling)';
        const mailUrl = process.env.MAIL_SERVICE_URL?.replace(/\/$/, '').trim();
        const internalToken = getInternalToken();
        const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '').trim();

        if (mailUrl && internalToken && siteUrl) {
            const dashboardUrl = `${siteUrl}/reis`;
            const confirmationUrl = !userId
                ? `${siteUrl}/reis/bevestiging?id=${signupId}&t=${encodeURIComponent(payload.access_token)}`
                : dashboardUrl;

            fetch(`${mailUrl}/api/mail/send`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${internalToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    templateId: 'trip-signup',
                    to: payload.email,
                    data: {
                        firstName: payload.first_name,
                        status: payload.status,
                        statusDisplay,
                        eventName: lockedTrip.name || `Reis #${tripId}`,
                        registrationId: signupId,
                        siteUrl,
                        dashboardUrl,
                        confirmationUrl,
                    },
                }),
            }).catch((error: unknown) => {
                safeConsoleError(
                    '[reis-mutations.actions.ts][createTripSignup] Failed to send trip signup email:',
                    error
                );
            });
        } else {
            safeConsoleError(
                '[reis-mutations.actions.ts][createTripSignup] Skipping confirmation email: missing MAIL_SERVICE_URL, INTERNAL_SERVICE_TOKEN or NEXT_PUBLIC_SITE_URL'
            );
        }

        return { success: true };
    } catch (error: unknown) {
        safeConsoleError(
            `[reis-mutations.actions.ts][createTripSignup] Failed to create trip signup for trip ${tripId}:`,
            error
        );
        return { success: false, message: 'Interne serverfout tijdens inschrijving.' };
    } finally {
        try {
            await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, lockToken);
        } catch (error: unknown) {
            safeConsoleError('[reis-mutations.actions.ts][createTripSignup] Failed to release lock:', error);
        }
    }
}
