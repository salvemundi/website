'use server';

import crypto from 'crypto';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { isActiveMember } from '@salvemundi/validations';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { checkRateLimit } from '@/server/utils/ratelimit';
import { tokensMatchConstantTime } from '@/server/security/token-compare';
import { financeApiClient } from '@/server/integrations/FinanceApiClient';
import { requireActionOrigin } from '@/server/utils/request-utils';
import { safeConsoleError } from '@/server/utils/logger';
import { countActiveEventSignupsDb } from '@/server/internal/activiteiten/activiteiten-db.utils';
import {
    evaluateActivityRetryEligibility,
    resolveActivityRetryPrice,
} from '@/server/internal/activiteiten/payment-retry.utils';
import { isActivityPast, isDeadlinePassed } from '@/shared/lib/utils/date';

const retryActivityPaymentSchema = z.object({
    signupId: z.number().int().positive(),
    token: z.string().trim().min(1).max(128).optional(),
});

export interface RetryActivityPaymentResult {
    success: boolean;
    checkoutUrl?: string;
    error?: string;
}

export async function retryActivityPayment(
    signupId: number,
    token?: string
): Promise<RetryActivityPaymentResult> {
    const rateLimitResult = await checkRateLimit(
        'activity-payment-retry',
        10,
        300,
        'Te veel betaalpogingen. Probeer het over een paar minuten opnieuw.'
    );
    if (!rateLimitResult.success) {
        return { success: false, error: rateLimitResult.error };
    }

    const parsed = retryActivityPaymentSchema.safeParse({ signupId, token });
    if (!parsed.success) {
        return { success: false, error: 'Ongeldige aanmelding.' };
    }

    const session = await getEnrichedSession();
    const currentUser = session?.user ?? null;

    if (!currentUser && !parsed.data.token) {
        return { success: false, error: 'Niet geautoriseerd om deze betaling opnieuw te starten.' };
    }

    try {
        const rows = await db.select({
            id: schema.event_signups.id,
            event_id: schema.event_signups.event_id,
            directus_relations: schema.event_signups.directus_relations,
            is_member: schema.event_signups.is_member,
            participant_email: schema.event_signups.participant_email,
            participant_name: schema.event_signups.participant_name,
            participant_phone: schema.event_signups.participant_phone,
            payment_status: schema.event_signups.payment_status,
            created_at: schema.event_signups.created_at,
            event_name: schema.events.name,
            event_date: schema.events.event_date,
            event_time: schema.events.event_time,
            event_date_end: schema.events.event_date_end,
            event_time_end: schema.events.event_time_end,
            registration_deadline: schema.events.registration_deadline,
            max_sign_ups: schema.events.max_sign_ups,
            price_members: schema.events.price_members,
            price_non_members: schema.events.price_non_members,
            owner_membership_status: schema.directus_users.membership_status,
            owner_membership_expiry: schema.directus_users.membership_expiry,
        })
            .from(schema.event_signups)
            .innerJoin(schema.events, eq(schema.event_signups.event_id, schema.events.id))
            .leftJoin(schema.directus_users, eq(schema.event_signups.directus_relations, schema.directus_users.id))
            .where(eq(schema.event_signups.id, parsed.data.signupId))
            .limit(1);

        if (rows.length === 0) {
            return { success: false, error: 'Aanmelding niet gevonden.' };
        }

        const signup = rows[0];

        let hasValidTransactionToken = false;
        if (parsed.data.token) {
            const txRows = await db.select({
                access_token: schema.transactions.access_token,
            })
                .from(schema.transactions)
                .where(eq(schema.transactions.registration, signup.id));

            hasValidTransactionToken = txRows.some((tx) =>
                tokensMatchConstantTime(tx.access_token, parsed.data.token)
            );
        }

        const eligibility = evaluateActivityRetryEligibility({
            paymentStatus: signup.payment_status,
            signupOwnerId: signup.directus_relations,
            signupEmail: signup.participant_email,
            currentUserId: currentUser?.id ?? null,
            currentUserEmail: currentUser?.email ?? null,
            hasValidTransactionToken,
            createdAt: signup.created_at,
            isPast: isActivityPast({
                event_date: signup.event_date,
                event_time: signup.event_time,
                event_date_end: signup.event_date_end,
                event_time_end: signup.event_time_end,
            }),
            isDeadlinePassed: isDeadlinePassed(signup.registration_deadline),
        });

        if (!eligibility.allowed) {
            return { success: false, error: eligibility.error };
        }

        if (signup.max_sign_ups !== null) {
            const currentSignupCount = await countActiveEventSignupsDb(signup.event_id, undefined, signup.id);
            if (currentSignupCount >= signup.max_sign_ups) {
                return { success: false, error: 'Deze activiteit is inmiddels helaas vol.' };
            }
        }

        await db.update(schema.event_signups)
            .set({ created_at: new Date().toISOString() })
            .where(eq(schema.event_signups.id, signup.id));

        const ownerIsActiveMember = signup.directus_relations
            ? isActiveMember({
                  membership_status: signup.owner_membership_status,
                  membership_expiry: signup.owner_membership_expiry,
              })
            : Boolean(signup.is_member);

        const price = resolveActivityRetryPrice({
            isMember: ownerIsActiveMember,
            priceMembers: signup.price_members,
            priceNonMembers: signup.price_non_members,
        });

        if (price <= 0) {
            return { success: false, error: 'Deze activiteit is gratis.' };
        }

        const baseUrl = await requireActionOrigin();
        const paymentData = await financeApiClient.requestPayment({
            amount: price,
            description: `Retry Signup: ${signup.event_name}`,
            registrationId: signup.id,
            registrationType: 'event_signup',
            email: signup.participant_email ?? '',
            firstName: signup.participant_name ?? '',
            phoneNumber: signup.participant_phone,
            userId: signup.directus_relations,
            isContribution: false,
            redirectUrl: `${baseUrl}/activiteiten/bevestiging?id=${signup.id}`,
            idempotencyKey: `event-retry-${signup.id}-${crypto.randomUUID()}`,
        });

        if (paymentData.checkoutUrl) {
            return { success: true, checkoutUrl: paymentData.checkoutUrl };
        }

        return { success: false, error: 'Kon geen nieuwe betaling aanmaken. Probeer het later opnieuw.' };
    } catch (error: unknown) {
        safeConsoleError('[payment-retry.actions.ts][retryActivityPayment] Unexpected failure:', error);
        return { success: false, error: 'Er is een onverwachte fout opgetreden. Probeer het later opnieuw.' };
    }
}
