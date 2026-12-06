import 'server-only';

import { z } from 'zod';

import { isActiveMember } from '@salvemundi/validations';
import { type Activiteit, type EventSignup, eventSignupFormSchema, type EventSignupForm } from '@salvemundi/validations/schema/activity.zod';
import { revalidateTag } from 'next/cache';

import {
    getActivitiesInternal,
    getActivityByIdInternal,
    getActivityBySlugInternal,
    type GetActivitiesOptions
} from "@/server/queries/activiteiten/beheer-activiteiten.queries";
import {
    countActiveEventSignupsDb,
    createEventSignupDb,
    deleteEventSignupDb,
    fetchUserEventSignupsDb
} from '@/server/internal/activiteiten/activiteiten-db.utils';
import { fetchUserPubCrawlSignupsDb } from '@/server/internal/kroegentocht/kroegentocht-signup-db.utils';
import { generateActivityQrToken } from '@/server/internal/activiteiten/activiteiten-checkin';
import { getFinanceServiceUrl, getInternalHeaders, fetchWithTimeout } from '@/server/internal/activiteiten/activiteiten.utils';
import { safeConsoleError } from '@/server/utils/logger';
import { isDeadlinePassed } from '@/shared/lib/utils/date';

// Mollie end-states where the payment did not succeed; these signups must not block a new signup.
const DEAD_PAYMENT_STATUSES = ['failed', 'canceled', 'expired'];

interface FinancePaymentResponse {
    checkoutUrl?: string;
}

export async function getActivities(
    email?: string,
    options?: GetActivitiesOptions
): Promise<(Activiteit & { is_signed_up?: boolean })[]> {
    const activities = await getActivitiesInternal(true, options);

    if (!email) return activities;

    try {
        const userSignups = await fetchUserEventSignupsDb(email);
        const signedUpEventIds = new Set(userSignups.filter(s => s.payment_status === 'paid').map(s => Number(s.event_id)));

        const pubCrawlSignups = await fetchUserPubCrawlSignupsDb(email);
        const signedUpPubCrawlIds = new Set(pubCrawlSignups.filter(s => s.payment_status === 'paid').map(s => Number(s.pub_crawl_event_id.id)));

        return activities.map(activity => ({
            ...activity,
            is_signed_up: (activity as Activiteit & { type?: string }).type === 'pub_crawl'
                ? signedUpPubCrawlIds.has(Number(activity.id))
                : signedUpEventIds.has(Number(activity.id))
        }));
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[public-activiteit.actions.ts][getActivities] ', `Failed to fetch user signups for activities: ${typedError.message}`);
        return activities;
    }
}

export async function getActivityById(id: string): Promise<Activiteit | null> {
    const cleanId = id.includes('-') ? id.split('-')[0] : id;
    if (!/^\d+$/.test(cleanId)) return null;
    return await getActivityByIdInternal(cleanId);
}

export async function getActivityBySlug(slug: string): Promise<Activiteit | null> {
    return await getActivityBySlugInternal(slug);
}

export async function getActivitySignupCount(eventId: number): Promise<number> {
    return await countActiveEventSignupsDb(eventId);
}

export async function checkUserSignupStatus(eventId: number, email: string, userId?: string | null) {
    try {
        const { db, schema } = await import('@salvemundi/db');
        const { eq, and, or, sql, notInArray, desc, isNotNull } = await import('drizzle-orm');

        const rows = await db.select({
            id: schema.event_signups.id,
            qr_token: schema.event_signups.qr_token,
            payment_status: schema.event_signups.payment_status
        }).from(schema.event_signups)
        .where(
            and(
                eq(schema.event_signups.event_id, eventId),
                or(
                    sql`LOWER(${schema.event_signups.participant_email}) = LOWER(${email})`,
                    and(
                        isNotNull(schema.event_signups.directus_relations),
                        eq(schema.event_signups.directus_relations, userId || '')
                    )
                ),
                notInArray(schema.event_signups.payment_status, DEAD_PAYMENT_STATUSES)
            )
        )
        .orderBy(desc(schema.event_signups.created_at))
        .limit(1);

        if (rows.length > 0) {
            const row = rows[0];

            return {
                isSignedUp: true,
                id: row.id,
                qrToken: row.qr_token || '',
                paymentStatus: row.payment_status || 'open'
            };
        }
        return { isSignedUp: false };
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[public-activiteit.actions.ts][checkUserSignupStatus] ', `Failed to check user signup status: ${typedError.message}`);
        throw new Error('Er is een fout opgetreden bij het controleren van uw inschrijving');
    }
}

export async function signupForActivityForUser(data: EventSignupForm, session: { user: { id: string; membership_status?: string | null; membership_expiry?: string | Date | null } } | null, paymentReturnURL?: string) {
    const { checkRateLimit } = await import('@/server/utils/ratelimit');
    const rateLimitResult = await checkRateLimit('event-signup', 10, 600, 'Te veel aanmeldingen vanaf dit IP-adres. Probeer het over een kwartier opnieuw.');
    if (!rateLimitResult.success) return rateLimitResult;

    const parsed = eventSignupFormSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, errors: z.flattenError(parsed.error).fieldErrors };
    }

    if (parsed.data.website) {
        return { success: false, error: 'Spam detected' };
    }

    const { getRedis } = await import('@/server/auth/redis-client');
    const redis = await getRedis();
    const lockKey = `lock:event:${parsed.data.event_id}:signup`;
    const lockToken = Math.random().toString(36).substring(2);
    let lockAcquired = false;

    for (let i = 0; i < 10; i++) {
        const result = await redis.set(lockKey, lockToken, 'PX', 10000, 'NX'); // 10s TTL
        if (result === 'OK') {
            lockAcquired = true;
            break;
        }
        await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 300));
    }

    if (!lockAcquired) {
        return { success: false, error: 'De server is momenteel erg druk. Probeer het over een paar seconden opnieuw.' };
    }

    try {
        const userId = session?.user.id;

        const activity = await getActivityById(String(parsed.data.event_id));
        if (!activity) return { success: false, error: 'Activiteit niet gevonden' };

        if (isDeadlinePassed(activity.registration_deadline)) {
            return { success: false, error: 'De inschrijfdeadline voor deze activiteit is verstreken.' };
        }

        if (activity.max_sign_ups !== null) {
            const currentSignupCount = await getActivitySignupCount(parsed.data.event_id);
            if (currentSignupCount >= activity.max_sign_ups) {
                return { success: false, error: 'Deze activiteit is helaas vol.' };
            }
        }

        const user = session?.user;
        const isMember = isActiveMember(user);

        if (activity.only_members && !isMember) {
            return { success: false, error: 'Deze activiteit is alleen voor actieve leden.' };
        }
        const priceRaw = (isMember ? activity.price_members : activity.price_non_members);
        const price = Number(priceRaw);

        const { db, schema } = await import('@salvemundi/db');
        const { eq, and, or, sql, notInArray } = await import('drizzle-orm');

        let participantName = parsed.data.name;
        let participantEmail = parsed.data.email;
        let participantPhone = parsed.data.phoneNumber;

        if (!userId) {
            const { phoneNumberSchema } = await import('@salvemundi/validations');
            const phoneResult = phoneNumberSchema.safeParse(parsed.data.phoneNumber);
            if (!phoneResult.success) {
                return { success: false, error: 'Telefoonnummer is verplicht voor gasten.' };
            }
        }

        if (userId) {
            const dbUser = await db.query.directus_users.findFirst({
                where: eq(schema.directus_users.id, userId),
                columns: { first_name: true, last_name: true, email: true, phone_number: true }
            });
            if (dbUser) {
                const officialName = `${dbUser.first_name || ''} ${dbUser.last_name || ''}`.trim();
                if (officialName) participantName = officialName;
                if (dbUser.email) participantEmail = dbUser.email;
                if (dbUser.phone_number) participantPhone = dbUser.phone_number;
            }
        }

        const duplicateCondition = userId
            ? or(
                sql`LOWER(${schema.event_signups.participant_email}) = LOWER(${participantEmail})`,
                eq(schema.event_signups.directus_relations, userId)
            )
            : sql`LOWER(${schema.event_signups.participant_email}) = LOWER(${participantEmail})`;

        const rows = await db.select({
            id: schema.event_signups.id
        }).from(schema.event_signups).where(
            and(
                eq(schema.event_signups.event_id, parsed.data.event_id),
                duplicateCondition,
                notInArray(schema.event_signups.payment_status, DEAD_PAYMENT_STATUSES)
            )
        ).limit(1);

        if (rows.length > 0) {
            return { success: false, error: 'U bent al aangemeld voor deze activiteit.' };
        }

        const qrToken = generateActivityQrToken(parsed.data.event_id);

        const payload: Partial<EventSignup> = {
            event_id: parsed.data.event_id,
            participant_name: participantName,
            participant_email: participantEmail,
            participant_phone: participantPhone,
            payment_status: price > 0 ? 'open' : 'paid',
            qr_token: qrToken,
            directus_relations: userId || null,
            is_member: isMember
        };

        const signupId = await createEventSignupDb(payload);
        if (!signupId) throw new Error('Could not write to database');

        revalidateTag(`event_signups_${parsed.data.event_id}`, 'max');

        if (price > 0) {
            const financeUrl = `${getFinanceServiceUrl()}/api/finance/create`;
            const paymentRes = await fetchWithTimeout(financeUrl, {
                method: 'POST',
                headers: getInternalHeaders(),
                timeout: 10000,
                body: JSON.stringify({
                    amount: price,
                    description: `Signup: ${activity.name}`,
                    registrationId: signupId,
                    registrationType: 'event_signup',
                    email: participantEmail,
                    firstName: participantName,
                    phoneNumber: participantPhone,
                    userId: userId,
                    isContribution: false,
                    redirectUrl: paymentReturnURL || `${process.env.PUBLIC_URL}/activiteiten/bevestiging?id=${signupId}`
                })
            });
            const paymentData = (await paymentRes.json()) as FinancePaymentResponse;
            if (paymentRes.ok && paymentData.checkoutUrl) {
                return { success: true, checkoutUrl: paymentData.checkoutUrl, signupId };
            }

            safeConsoleError('[public-activiteit.actions.ts][signupForActivity] ', `Payment creation failed. Status: ${paymentRes.status}, Response: ${JSON.stringify(paymentData)}`);

            try {
                await deleteEventSignupDb(signupId);
            } catch (deleteError: unknown) {
                const typedDeleteError = deleteError instanceof Error ? deleteError : new Error(String(deleteError));
                safeConsoleError('[public-activiteit.actions.ts][signupForActivity] ', `Failed to delete signup ${signupId}: ${typedDeleteError.message}`);
                throw new Error('Er is een fout opgetreden bij het aanmelden voor deze activiteit');
            }

            return { success: false, error: 'Er is een fout opgetreden bij het aanmelden voor deze activiteit' };
        } else {
            const eventPayload = {
                event: 'ACTIVITY_SIGNUP_SUCCESS',
                timestamp: new Date().toISOString(),
                email: parsed.data.email,
                name: parsed.data.name,
                eventName: activity.name,
                eventDate: activity.event_date,
                signupId: signupId,
                qrToken: qrToken,
                accessToken: qrToken
            };

            await redis.xadd('v7:events', 'MAXLEN', '~', '10000', '*', 'payload', JSON.stringify(eventPayload));

            return {
                success: true,
                message: 'Inschrijving geslaagd!',
                signupId: signupId,
                qrToken: qrToken
            };
        }
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        if ((typedError as { code?: string }).code === '23505') {
            return { success: false, error: 'U bent al aangemeld voor deze activiteit.' };
        }

        safeConsoleError('[public-activiteit.actions.ts][signupForActivity] ', `Unexpected error: ${typedError.message} - ${String(error)}`);

        return { success: false, error: 'Er is een fout opgetreden bij die inschrijving.' };
    } finally {
        const currentToken = await redis.get(lockKey);
        if (currentToken === lockToken) {
            await redis.del(lockKey);
        }
    }
}
