'use server';

import { checkRateLimit } from '@/server/utils/ratelimit';
import {
    fetchFinancePaymentStatus,
    isValidFinanceStatusId,
} from '@/server/integrations/FinanceApiClient';
import {
    parseFinanceTransactionStatus,
    type PaymentStatus,
} from '@/shared/lib/payment-status';

interface FinanceStatusApiResponse {
    payment_status?: unknown;
}

export async function getPaymentStatusAction(
    token: string
): Promise<
    | { success: true; status: PaymentStatus }
    | { success: false; status: PaymentStatus; error: string }
> {
    try {
        const rateLimitResult = await checkRateLimit(
            'payment-status',
            30,
            60,
            'Te veel verzoeken. Probeer het later opnieuw.'
        );
        if (!rateLimitResult.success) {
            return { success: false, status: 'error', error: rateLimitResult.error };
        }

        if (!isValidFinanceStatusId(token)) {
            return { success: false, status: 'error', error: 'Ongeldige betaalreferentie.' };
        }

        const response = await fetchFinancePaymentStatus(token);
        if (!response || !response.ok) {
            return { success: false, status: 'error', error: 'Status ophalen mislukt bij betaalservice.' };
        }

        const data = (await response.json()) as FinanceStatusApiResponse;
        const status = parseFinanceTransactionStatus(data.payment_status);
        if (!status) {
            return { success: false, status: 'error', error: 'Onbekende betaalstatus ontvangen.' };
        }

        return {
            success: true,
            status,
        };
    } catch {
        return { success: false, status: 'error', error: 'Interne fout bij ophalen betaalstatus.' };
    }
}
