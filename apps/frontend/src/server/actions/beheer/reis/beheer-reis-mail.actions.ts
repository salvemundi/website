'use server';

import { db, schema } from '@salvemundi/db';
import { and, eq, inArray } from 'drizzle-orm';
import {
    sendBulkTripEmailSchema,
    sendBulkTripPaymentEmailsSchema,
    sendTripGroupingMailSchema,
    sendTripPaymentEmailSchema,
    type SendBulkTripEmailInput,
    type SendBulkTripPaymentEmailsInput,
    type SendTripGroupingMailInput,
    type SendTripPaymentEmailInput,
    type TripPaymentType,
} from '@salvemundi/validations/schema/beheer-trip.zod';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';

interface FinanceErrorResponse {
    error?: string;
    message?: string;
}

const getInternalToken = (): string | null => {
    const token = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();
    return token || null;
};

async function sendPaymentEmailRequest(
    signupId: number,
    tripId: number,
    paymentType: TripPaymentType
): Promise<{ success: true } | { success: false; error: string }> {
    const financeUrl = process.env.FINANCE_SERVICE_URL?.trim();
    const internalToken = getInternalToken();
    if (!financeUrl || !internalToken) {
        return { success: false, error: 'Betaalservice is niet geconfigureerd.' };
    }

    const url = new URL('/api/finance/trip-payment-request', financeUrl);
    const response = await fetch(url.toString(), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${internalToken}`,
        },
        body: JSON.stringify({
            signupId,
            tripId,
            paymentType,
        }),
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => 'Unknown API Error');
        let parsedError = 'Betaalverzoek verzenden mislukt.';
        try {
            const parsed = JSON.parse(errText) as FinanceErrorResponse;
            parsedError = parsed.error || parsed.message || parsedError;
        } catch {
            // Keep safe generic fallback
        }
        safeConsoleError('[beheer-reis-mail.actions.ts][sendPaymentEmailRequest] ', errText);
        return { success: false, error: parsedError };
    }

    return { success: true };
}

const executeSendPaymentEmail = withBeheerAction<
    SendTripPaymentEmailInput,
    SendTripPaymentEmailInput,
    { success: boolean; error?: string }
>({
    actionName: 'beheer-reis-mail.sendPaymentEmail',
    feature: 'reis',
    schema: sendTripPaymentEmailSchema,
    validationErrorMessage: 'Ongeldige invoer voor betaalverzoek.',
    fallbackErrorMessage: 'Onbekende fout',
    audit: {
        action: 'reis.mail.payment_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async ({ signupId, tripId, paymentType }, ctx) => {
        ctx.setAudit({
            resource: { type: 'trip_signup', id: String(signupId), label: `Reis-aanmelding #${signupId}` },
            metadata: { trip_id: tripId, signup_id: signupId, payment_type: paymentType },
        });
        return sendPaymentEmailRequest(signupId, tripId, paymentType);
    },
});

export async function sendPaymentEmail(
    signupId: number,
    tripId: number,
    paymentType: TripPaymentType
): Promise<{ success: boolean; error?: string }> {
    return executeSendPaymentEmail({ signupId, tripId, paymentType });
}

const executeSendBulkTripEmail = withBeheerAction<
    SendBulkTripEmailInput,
    SendBulkTripEmailInput,
    { success: boolean; queuedCount?: number; error?: string }
>({
    actionName: 'beheer-reis-mail.sendBulkTripEmail',
    feature: 'reis',
    schema: sendBulkTripEmailSchema,
    validationErrorMessage: 'Ongeldige invoer voor bulk e-mail.',
    fallbackErrorMessage: 'Verzenden mislukt',
    audit: {
        action: 'reis.mail.bulk_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async (data, ctx) => {
        const mailUrl = process.env.MAIL_SERVICE_URL?.trim();
        const internalToken = getInternalToken();
        if (!mailUrl || !internalToken) {
            return { success: false, error: 'Mailservice is niet geconfigureerd.' };
        }

        const tripSignups = await db
            .select({ email: schema.trip_signups.email })
            .from(schema.trip_signups)
            .where(eq(schema.trip_signups.trip_id, data.tripId));

        const allowedEmails = new Set(
            tripSignups
                .map((s) => s.email?.trim().toLowerCase())
                .filter((email): email is string => Boolean(email))
        );

        const unauthorizedRecipient = data.recipients.find(
            (r) => !allowedEmails.has(r.email.trim().toLowerCase())
        );
        if (unauthorizedRecipient) {
            return {
                success: false,
                error: 'Een of meer ontvangers behoren niet tot de geselecteerde reis.',
            };
        }

        ctx.setAudit({
            resource: { type: 'trip', id: String(data.tripId), label: `Reis #${data.tripId}` },
            metadata: {
                trip_id: data.tripId,
                recipient_count: data.recipients.length,
                subject: data.subject,
            },
        });

        const url = new URL('/api/mail/send-bulk', mailUrl);
        const response = await fetch(url.toString(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${internalToken}`,
            },
            body: JSON.stringify({
                to: data.recipients,
                subject: data.subject,
                template: 'trip-announcement',
                data: {
                    message: data.message,
                    tripId: data.tripId,
                },
            }),
        });

        if (!response.ok) {
            const errorData = (await response.json().catch(() => ({}))) as unknown;
            safeConsoleError('[beheer-reis-mail.actions.ts][sendBulkTripEmail] ', errorData);
            ctx.setAudit({ metadata: { response_status: response.status } });
            return { success: false, error: 'Bulk e-mail verzenden mislukt' };
        }

        const payload = (await response.json().catch(() => ({}))) as { queuedCount?: unknown };
        const queuedCount = typeof payload.queuedCount === 'number' ? payload.queuedCount : data.recipients.length;
        return { success: true, queuedCount };
    },
});

export async function sendBulkTripEmail(
    data: SendBulkTripEmailInput
): Promise<{ success: boolean; queuedCount?: number; error?: string }> {
    return executeSendBulkTripEmail(data);
}

export type BulkPaymentEmailsResult = {
    success: boolean;
    error?: string;
    errors?: string[];
    successCount?: number;
    failCount?: number;
};

const executeSendBulkPaymentEmails = withBeheerAction<
    SendBulkTripPaymentEmailsInput,
    SendBulkTripPaymentEmailsInput,
    BulkPaymentEmailsResult
>({
    actionName: 'beheer-reis-mail.sendBulkPaymentEmails',
    feature: 'reis',
    schema: sendBulkTripPaymentEmailsSchema,
    validationErrorMessage: 'Ongeldige invoer voor bulk betaalverzoeken.',
    fallbackErrorMessage: 'Verzenden van betaalverzoeken mislukt.',
    audit: {
        action: 'reis.mail.bulk_payment_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async ({ tripId, signupIds, paymentType }, ctx) => {
        const uniqueSignupIds = Array.from(new Set(signupIds));
        const validSignups = await db
            .select({ id: schema.trip_signups.id })
            .from(schema.trip_signups)
            .where(
                and(
                    eq(schema.trip_signups.trip_id, tripId),
                    inArray(schema.trip_signups.id, uniqueSignupIds)
                )
            );

        if (validSignups.length !== uniqueSignupIds.length) {
            return {
                success: false,
                error: 'Een of meer aanmeldingen behoren niet tot de geselecteerde reis.',
            };
        }

        let successCount = 0;
        let failCount = 0;
        const errors: string[] = [];

        for (const signupId of uniqueSignupIds) {
            try {
                const res = await sendPaymentEmailRequest(signupId, tripId, paymentType);
                if (res.success) {
                    successCount++;
                } else {
                    failCount++;
                    errors.push(`Deelnemer #${signupId}: ${res.error}`);
                }
            } catch (error) {
                safeConsoleError('[beheer-reis-mail.actions.ts][sendBulkPaymentEmails] ', error);
                failCount++;
                errors.push(`Deelnemer #${signupId}: Verzenden mislukt.`);
            }
        }

        ctx.setAudit({
            resource: { type: 'trip', id: String(tripId), label: `Reis #${tripId}` },
            metadata: {
                trip_id: tripId,
                payment_type: paymentType,
                total_count: uniqueSignupIds.length,
                success_count: successCount,
                fail_count: failCount,
            },
        });

        if (failCount > 0) {
            return {
                success: false,
                error: errors[0] ?? `${failCount} betaalverzoeken mislukt.`,
                errors,
                successCount,
                failCount,
            };
        }

        return {
            success: true,
            errors,
            successCount,
            failCount,
        };
    },
});

export async function sendBulkPaymentEmails(
    tripId: number,
    signupIds: number[],
    paymentType: TripPaymentType
): Promise<BulkPaymentEmailsResult> {
    return executeSendBulkPaymentEmails({ tripId, signupIds, paymentType });
}

interface MailServiceGroupingResponse {
    success?: boolean;
    tripName?: string;
    queuedCount?: number;
    withoutRoomCount?: number;
    withoutBusCount?: number;
    error?: string;
}

export type SendTripGroupingMailResult =
    | {
          success: true;
          tripName: string;
          queuedCount: number;
          withoutRoomCount: number;
          withoutBusCount: number;
      }
    | {
          success: false;
          error: string;
      };

const executeSendTripGroupingMail = withBeheerAction<
    SendTripGroupingMailInput,
    SendTripGroupingMailInput,
    SendTripGroupingMailResult
>({
    actionName: 'beheer-reis-mail.sendTripGroupingMail',
    feature: 'reis',
    schema: sendTripGroupingMailSchema,
    validationErrorMessage: 'Ongeldige invoer voor indelingsmail.',
    fallbackErrorMessage: 'Verzenden van indelingsmails mislukt.',
    audit: {
        action: 'reis.group.mail_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async (validatedData, ctx) => {
        const mailUrl = process.env.MAIL_SERVICE_URL?.trim();
        const internalToken = getInternalToken();
        if (!mailUrl || !internalToken) {
            return { success: false, error: 'Mailservice is niet geconfigureerd.' };
        }

        ctx.setAudit({
            resource: {
                type: 'trip',
                id: String(validatedData.tripId),
                label: `Reis #${validatedData.tripId}`,
            },
            metadata: {
                trip_id: validatedData.tripId,
                audience: validatedData.audience,
            },
        });

        const url = new URL('/api/mail/trip-grouping', mailUrl);
        const response = await fetch(url.toString(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${internalToken}`,
            },
            body: JSON.stringify(validatedData),
        });

        const payload = (await response.json().catch(() => ({}))) as MailServiceGroupingResponse;

        if (!response.ok || !payload.success) {
            safeConsoleError('[beheer-reis-mail.actions.ts][sendTripGroupingMail] ', payload);
            ctx.setAudit({ metadata: { response_status: response.status } });
            return {
                success: false,
                error: payload.error || 'Verzenden van indelingsmails mislukt.',
            };
        }

        const queuedCount = Number(payload.queuedCount ?? 0);
        const withoutRoomCount = Number(payload.withoutRoomCount ?? 0);
        const withoutBusCount = Number(payload.withoutBusCount ?? 0);
        const tripName = payload.tripName || `Reis #${validatedData.tripId}`;

        ctx.setAudit({
            resource: {
                type: 'trip',
                id: String(validatedData.tripId),
                label: tripName,
            },
            metadata: {
                trip_id: validatedData.tripId,
                audience: validatedData.audience,
                queued_count: queuedCount,
                without_room_count: withoutRoomCount,
                without_bus_count: withoutBusCount,
            },
        });

        return {
            success: true,
            tripName,
            queuedCount,
            withoutRoomCount,
            withoutBusCount,
        };
    },
});

export async function sendTripGroupingMailAction(
    input: SendTripGroupingMailInput
): Promise<SendTripGroupingMailResult> {
    return executeSendTripGroupingMail(input);
}

