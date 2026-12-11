'use server';

import {
    sendTripGroupingMailSchema,
    type SendTripGroupingMailInput,
} from '@salvemundi/validations/schema/beheer-trip.zod';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';

const FINANCE_URL = process.env.FINANCE_SERVICE_URL;
const INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

interface FinanceErrorResponse {
    error?: string;
    message?: string;
}

type PaymentType = 'deposit' | 'final';

async function sendPaymentEmailRequest(
    signupId: number,
    tripId: number,
    paymentType: PaymentType
): Promise<{ success: true } | { success: false; error: string }> {
    if (!INTERNAL_SERVICE_TOKEN) {
        throw new Error('Missing service token');
    }

    const url = new URL(`${FINANCE_URL}/api/finance/trip-payment-request`);
    const response = await fetch(url.toString(), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${INTERNAL_SERVICE_TOKEN}`,
        },
        body: JSON.stringify({
            signupId,
            tripId,
            paymentType,
        }),
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => 'Unknown API Error');
        let parsedError = errText;
        try {
            const parsed = JSON.parse(errText) as FinanceErrorResponse;
            parsedError = parsed.error || parsed.message || errText;
        } catch {
            // Keep raw response text
        }
        safeConsoleError('[trip-mail.actions.ts][sendPaymentEmailRequest] ', parsedError);
        return { success: false, error: parsedError };
    }

    return { success: true };
}

const executeSendPaymentEmail = withBeheerAction<
    { signupId: number; tripId: number; paymentType: PaymentType },
    { signupId: number; tripId: number; paymentType: PaymentType },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-reis-mail.sendPaymentEmail',
    feature: 'reis',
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
    paymentType: PaymentType
): Promise<{ success: boolean; error?: string }> {
    return executeSendPaymentEmail({ signupId, tripId, paymentType });
}

interface BulkTripEmailInput {
    tripId: number;
    recipients: { email: string; name: string }[];
    subject: string;
    message: string;
}

const executeSendBulkTripEmail = withBeheerAction<
    BulkTripEmailInput,
    BulkTripEmailInput,
    { success: boolean; queuedCount?: number; error?: string }
>({
    actionName: 'beheer-reis-mail.sendBulkTripEmail',
    feature: 'reis',
    fallbackErrorMessage: 'Verzenden mislukt',
    audit: {
        action: 'reis.mail.bulk_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async (data, ctx) => {
        if (!INTERNAL_SERVICE_TOKEN) {
            throw new Error('Missing service token');
        }

        ctx.setAudit({
            resource: { type: 'trip', id: String(data.tripId), label: `Reis #${data.tripId}` },
            metadata: {
                trip_id: data.tripId,
                recipient_count: data.recipients.length,
                subject: data.subject,
            },
        });

        const mailUrl = process.env.MAIL_SERVICE_URL;
        const response = await fetch(`${mailUrl}/api/mail/send-bulk`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${INTERNAL_SERVICE_TOKEN}`,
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
            safeConsoleError('[trip-mail.actions.ts][sendBulkTripEmail] ', errorData);
            ctx.setAudit({ metadata: { response_status: response.status } });
            return { success: false, error: 'Bulk e-mail verzenden mislukt' };
        }

        const payload = (await response.json().catch(() => ({}))) as { queuedCount?: unknown };
        const queuedCount = typeof payload.queuedCount === 'number' ? payload.queuedCount : data.recipients.length;
        return { success: true, queuedCount };
    },
});

export async function sendBulkTripEmail(
    data: BulkTripEmailInput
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
    { tripId: number; signupIds: number[]; paymentType: PaymentType },
    { tripId: number; signupIds: number[]; paymentType: PaymentType },
    BulkPaymentEmailsResult
>({
    actionName: 'beheer-reis-mail.sendBulkPaymentEmails',
    feature: 'reis',
    fallbackErrorMessage: 'Verzenden van betaalverzoeken mislukt.',
    audit: {
        action: 'reis.mail.bulk_payment_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async ({ tripId, signupIds, paymentType }, ctx) => {
        let successCount = 0;
        let failCount = 0;
        const errors: string[] = [];

        for (const signupId of signupIds) {
            try {
                const res = await sendPaymentEmailRequest(signupId, tripId, paymentType);
                if (res.success) {
                    successCount++;
                } else {
                    failCount++;
                    errors.push(`Deelnemer #${signupId}: ${res.error}`);
                }
            } catch (error) {
                const errMsg = error instanceof Error ? error.message : String(error);
                safeConsoleError('[trip-mail.actions.ts][sendBulkPaymentEmails] ', error);
                failCount++;
                errors.push(`Deelnemer #${signupId}: ${errMsg}`);
            }
        }

        ctx.setAudit({
            resource: { type: 'trip', id: String(tripId), label: `Reis #${tripId}` },
            metadata: {
                trip_id: tripId,
                payment_type: paymentType,
                total_count: signupIds.length,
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
    paymentType: PaymentType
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
    fallbackErrorMessage: 'Verzenden van indelingsmails mislukt.',
    audit: {
        action: 'reis.group.mail_sent',
        failureAction: 'reis.mail.failed',
    },
    handler: async (input, ctx) => {
        const validated = sendTripGroupingMailSchema.safeParse(input);
        if (!validated.success) {
            return { success: false, error: 'Ongeldige invoer voor indelingsmail.' };
        }

        if (!INTERNAL_SERVICE_TOKEN) {
            throw new Error('Missing service token');
        }

        const mailUrl = process.env.MAIL_SERVICE_URL;
        if (!mailUrl) {
            return { success: false, error: 'Mailservice is niet geconfigureerd.' };
        }

        ctx.setAudit({
            resource: {
                type: 'trip',
                id: String(validated.data.tripId),
                label: `Reis #${validated.data.tripId}`,
            },
            metadata: {
                trip_id: validated.data.tripId,
                audience: validated.data.audience,
            },
        });

        const response = await fetch(`${mailUrl}/api/mail/trip-grouping`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${INTERNAL_SERVICE_TOKEN}`,
            },
            body: JSON.stringify(validated.data),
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
        const tripName = payload.tripName || `Reis #${validated.data.tripId}`;

        ctx.setAudit({
            resource: {
                type: 'trip',
                id: String(validated.data.tripId),
                label: tripName,
            },
            metadata: {
                trip_id: validated.data.tripId,
                audience: validated.data.audience,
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

