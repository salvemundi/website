'use server';

import { randomUUID } from 'crypto';
import {
    fetchFinancePaymentStatus,
    isValidFinanceStatusId,
} from '@/server/integrations/FinanceApiClient';

import { z } from 'zod';

import {
    createReisPaymentEnrichmentSchema,
    type ReisPaymentEnrichment,
} from '@salvemundi/validations/schema/trip.zod';
import { db, schema } from '@salvemundi/db';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { validateTripSignupAccess } from '@/server/internal/reis/reis-access';
import { fetchTripByIdDb } from '@/server/internal/reis/reis-trip-db.utils';
import { getRedis } from '@/server/auth/redis-client';
import { checkRateLimit } from '@/server/utils/ratelimit';
import { normalizeDate } from '@/lib/utils/date-utils';
import { safeConsoleError } from '@/server/utils/logger';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
`;

const signupIdSchema = z.number().int().positive();
const paymentTypeSchema = z.enum(['deposit', 'final']);
const activitySelectionsSchema = z.array(
    z.object({
        activityId: z.number().int().positive(),
        options: z.record(z.string(), z.unknown()),
    })
).max(50);

interface TripPaymentErrorResponse {
    message?: string;
}

interface TripPaymentSuccessResponse {
    checkoutUrl: string;
}

interface PaymentStatusResponse {
    payment_status: 'paid' | 'open' | 'expired' | 'failed' | 'canceled';
}

export async function updateSignupDetails(
    signupId: number,
    data: ReisPaymentEnrichment,
    token?: string
): Promise<{ success: true } | { success: false; error: string; fieldErrors?: Record<string, string[]> }> {
    try {
        const rateLimitResult = await checkRateLimit(
            'reis-update-details',
            20,
            60,
            'Te veel verzoeken. Probeer het over een minuut opnieuw.'
        );
        if (!rateLimitResult.success) {
            return { success: false, error: rateLimitResult.error };
        }
        if (!signupIdSchema.safeParse(signupId).success) {
            return { success: false, error: 'Ongeldige inschrijving.' };
        }

        const access = await validateTripSignupAccess(signupId, token);
        if (!access.authorized) {
            return { success: false, error: access.error };
        }

        if (!access.signup.trip_id) {
            return { success: false, error: 'Reis niet gevonden.' };
        }

        const trip = await fetchTripByIdDb(access.signup.trip_id);
        if (!trip) {
            return { success: false, error: 'Reis niet gevonden.' };
        }

        const normalizedData: ReisPaymentEnrichment = {
            ...data,
            date_of_birth: data.date_of_birth ? (normalizeDate(data.date_of_birth) || data.date_of_birth) : data.date_of_birth,
            document_expiry_date: data.document_expiry_date
                ? (normalizeDate(data.document_expiry_date) || data.document_expiry_date)
                : data.document_expiry_date,
        };

        const serverSchema = createReisPaymentEnrichmentSchema({
            isBusTrip: Boolean(trip.is_bus_trip),
            tripEndDate: trip.end_date ?? null,
        });

        const validated = serverSchema.safeParse(normalizedData);
        if (!validated.success) {
            return {
                success: false,
                error: 'Vul alle verplichte velden correct in.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
            };
        }

        const { is_bus_trip: _, ...dbData } = validated.data;

        await db.update(schema.trip_signups).set(dbData).where(eq(schema.trip_signups.id, signupId));

        return { success: true };
    } catch (error: unknown) {
        safeConsoleError(`[reis-payment.actions.ts][updateSignupDetails] Failed to update signup ${signupId}:`, error);
        return { success: false, error: 'Opslaan mislukt door een serverfout.' };
    }
}

export async function syncSignupActivities(
    signupId: number,
    selections: { activityId: number; options: { [key: string]: unknown } }[],
    token?: string
): Promise<{ success: true } | { success: false; error: string }> {
    try {
        const rateLimitResult = await checkRateLimit(
            'reis-sync-activities',
            20,
            60,
            'Te veel verzoeken. Probeer het over een minuut opnieuw.'
        );
        if (!rateLimitResult.success) return { success: false, error: rateLimitResult.error };

        if (!signupIdSchema.safeParse(signupId).success) {
            return { success: false, error: 'Ongeldige inschrijving.' };
        }
        const parsedSelections = activitySelectionsSchema.safeParse(selections);
        if (!parsedSelections.success) {
            return { success: false, error: 'Ongeldige activiteitenselectie.' };
        }

        const deduplicatedMap = new Map<number, (typeof parsedSelections.data)[number]>();
        for (const item of parsedSelections.data) {
            deduplicatedMap.set(item.activityId, item);
        }
        const safeSelections = Array.from(deduplicatedMap.values());

        const access = await validateTripSignupAccess(signupId, token);
        if (!access.authorized) return { success: false, error: access.error };

        if (!access.signup.trip_id) {
            return { success: false, error: 'Reis niet gevonden.' };
        }

        if (access.signup.status === 'cancelled' || access.signup.status === 'waitlist') {
            return {
                success: false,
                error: 'Activiteiten kunnen niet worden gewijzigd voor een geannuleerde aanmelding of wachtlijstplek.',
            };
        }

        if (access.signup.full_payment_paid) {
            return {
                success: false,
                error: 'Activiteiten kunnen niet meer worden gewijzigd nadat de restbetaling is voldaan.',
            };
        }

        const signupTripId = access.signup.trip_id;
        const redis = await getRedis();
        const lockKey = `lock:trip-activity-sync:${signupTripId}`;
        const lockToken = randomUUID();
        let lockAcquired = false;

        for (let i = 0; i < 20; i++) {
            const res = await redis.set(lockKey, lockToken, 'PX', 10000, 'NX');
            if (res === 'OK') {
                lockAcquired = true;
                break;
            }
            await new Promise((r) => setTimeout(r, 250));
        }

        if (!lockAcquired) {
            return { success: false, error: 'Systeem is bezig. Probeer het over een paar seconden opnieuw.' };
        }

        try {
            return await db.transaction(async (tx) => {
                const currentRows = await tx
                    .select({
                        id: schema.trip_signup_activities.id,
                        trip_activity_id: schema.trip_signup_activities.trip_activity_id,
                    })
                    .from(schema.trip_signup_activities)
                    .where(eq(schema.trip_signup_activities.trip_signup_id, signupId));

                const currentActivityIdSet = new Set(
                    currentRows
                        .map((c) => Number(c.trip_activity_id))
                        .filter((id) => Number.isFinite(id) && id > 0)
                );

                if (safeSelections.length > 0) {
                    const requestedIds = safeSelections.map((s) => s.activityId);
                    const activities = await tx
                        .select({
                            id: schema.trip_activities.id,
                            trip_id: schema.trip_activities.trip_id,
                            name: schema.trip_activities.name,
                            is_active: schema.trip_activities.is_active,
                            max_participants: schema.trip_activities.max_participants,
                            max_selections: schema.trip_activities.max_selections,
                        })
                        .from(schema.trip_activities)
                        .where(inArray(schema.trip_activities.id, requestedIds));

                    const activityMap = new Map(activities.map((a) => [a.id, a]));

                    for (const selection of safeSelections) {
                        const activity = activityMap.get(selection.activityId);
                        if (!activity || activity.trip_id !== signupTripId) {
                            return { success: false as const, error: 'Een of meer gekozen activiteiten horen niet bij deze reis.' };
                        }

                        if (!activity.is_active) {
                            return { success: false as const, error: 'Een of meer gekozen activiteiten zijn niet actief.' };
                        }

                        const selectedOptionsCount = Object.values(selection.options).filter(Boolean).length;
                        if (
                            activity.max_selections !== null &&
                            activity.max_selections > 0 &&
                            selectedOptionsCount > activity.max_selections
                        ) {
                            return {
                                success: false as const,
                                error: `Je kunt maximaal ${activity.max_selections} optie(s) kiezen voor ${activity.name || 'deze activiteit'}.`,
                            };
                        }

                        if (
                            activity.max_participants !== null &&
                            activity.max_participants > 0 &&
                            !currentActivityIdSet.has(activity.id)
                        ) {
                            const countRows = await tx
                                .select({ count: sql<number>`count(*)::int` })
                                .from(schema.trip_signup_activities)
                                .innerJoin(
                                    schema.trip_signups,
                                    eq(schema.trip_signup_activities.trip_signup_id, schema.trip_signups.id)
                                )
                                .where(
                                    and(
                                        eq(schema.trip_signup_activities.trip_activity_id, activity.id),
                                        ne(schema.trip_signups.status, 'cancelled')
                                    )
                                );

                            const currentCount = Number(countRows[0]?.count ?? 0);
                            if (currentCount >= activity.max_participants) {
                                return {
                                    success: false as const,
                                    error: `${activity.name || 'Deze activiteit'} is helaas vol.`,
                                };
                            }
                        }
                    }
                }

                const selectedIdSet = new Set(safeSelections.map((s) => s.activityId));
                const toRemove = currentRows
                    .filter((c) => !selectedIdSet.has(Number(c.trip_activity_id)))
                    .map((c) => Number(c.id));

                if (toRemove.length > 0) {
                    await tx
                        .delete(schema.trip_signup_activities)
                        .where(inArray(schema.trip_signup_activities.id, toRemove));
                }

                for (const s of safeSelections) {
                    const existing = currentRows.find((c) => Number(c.trip_activity_id) === s.activityId);
                    if (existing) {
                        await tx
                            .update(schema.trip_signup_activities)
                            .set({ selected_options: s.options })
                            .where(eq(schema.trip_signup_activities.id, existing.id));
                    } else {
                        await tx.insert(schema.trip_signup_activities).values({
                            trip_signup_id: signupId,
                            trip_activity_id: s.activityId,
                            selected_options: s.options,
                        });
                    }
                }

                return { success: true as const };
            });
        } finally {
            try {
                await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, lockToken);
            } catch (error: unknown) {
                safeConsoleError('[reis-payment.actions.ts][syncSignupActivities] Failed to release lock:', error);
            }
        }
    } catch (error: unknown) {
        safeConsoleError(`[reis-payment.actions.ts][syncSignupActivities] Failed for signup ${signupId}:`, error);
        return { success: false, error: 'Synchroniseren van activiteiten mislukt.' };
    }
}

export async function initiateTripPaymentAction(
    signupId: number,
    paymentType: 'deposit' | 'final',
    token?: string
): Promise<{ success: true; checkoutUrl: string } | { success: false; error: string }> {
    try {
        const rateLimitResult = await checkRateLimit(
            'reis-initiate-payment',
            10,
            300,
            'Te veel betaalpogingen. Probeer het over een paar minuten opnieuw.'
        );
        if (!rateLimitResult.success) return { success: false, error: rateLimitResult.error };

        if (!signupIdSchema.safeParse(signupId).success || !paymentTypeSchema.safeParse(paymentType).success) {
            return { success: false, error: 'Ongeldige betaalaanvraag.' };
        }

        const access = await validateTripSignupAccess(signupId, token);
        if (!access.authorized) return { success: false, error: access.error };

        const financeServiceUrl = process.env.FINANCE_SERVICE_URL?.trim();
        const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
        if (!financeServiceUrl || !internalToken) {
            return { success: false, error: 'Betaalservice niet geconfigureerd.' };
        }

        const response = await fetch(`${financeServiceUrl}/api/finance/trip-payment-request`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${internalToken}`,
            },
            body: JSON.stringify({
                signupId,
                tripId: access.signup.trip_id,
                paymentType,
                isConfirmedByUser: true,
            }),
        });

        if (!response.ok) {
            const errData = (await response.json().catch(() => ({}))) as TripPaymentErrorResponse & { error?: string };
            safeConsoleError(
                `[reis-payment.actions.ts][initiateTripPaymentAction] Finance service returned status ${response.status}:`,
                errData
            );
            return { success: false, error: errData.message || errData.error || 'Betaalverzoek mislukt.' };
        }

        const data = (await response.json()) as TripPaymentSuccessResponse;
        return { success: true, checkoutUrl: data.checkoutUrl };
    } catch (error: unknown) {
        safeConsoleError(
            '[reis-payment.actions.ts][initiateTripPaymentAction] Exception in initiateTripPaymentAction:',
            error
        );
        return { success: false, error: 'Interne fout bij starten betaling.' };
    }
}

export async function getPaymentStatusAction(
    mollieId: string
): Promise<{ success: true; payment_status: PaymentStatusResponse['payment_status'] } | { success: false; error: string }> {
    try {
        const rateLimitResult = await checkRateLimit(
            'payment-status',
            30,
            60,
            'Te veel verzoeken. Probeer het later opnieuw.'
        );
        if (!rateLimitResult.success) {
            return { success: false, error: rateLimitResult.error };
        }

        if (!isValidFinanceStatusId(mollieId)) {
            return { success: false, error: 'Ongeldige betaalreferentie.' };
        }

        if (!process.env.FINANCE_SERVICE_URL?.trim()) {
            return { success: false, error: 'Betaalservice niet geconfigureerd.' };
        }

        const response = await fetchFinancePaymentStatus(mollieId);

        if (!response || !response.ok) {
            return { success: false, error: 'Status ophalen mislukt bij betaalservice.' };
        }

        const data = (await response.json()) as PaymentStatusResponse;
        return {
            success: true,
            payment_status: data.payment_status,
        };
    } catch {
        return { success: false, error: 'Interne fout bij ophalen betaalstatus.' };
    }
}
