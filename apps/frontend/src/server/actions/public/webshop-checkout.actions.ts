'use server';

import { z } from 'zod';
import { webshopPreorderFormSchema, type WebshopPreorderForm } from '@salvemundi/validations/schema/webshop.zod';
import { withMemberAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { HttpFinanceApiClient } from '@/server/integrations/FinanceApiClient';
import { OrderRepository } from '@/server/repositories/OrderRepository';
import { WebshopService } from '@/server/services/WebshopService';
import { checkRateLimit } from '@/server/utils/ratelimit';
import {
    getPreorderStatus,
    syncPreorderPaymentStatus,
    type PublicPreorderStatusDTO,
} from '@/server/queries/webshop/public-webshop.queries';
import { resolveWebshopPreorderStatus } from '@/server/internal/webshop/webshop-preorder-status.utils';
import type { PaymentStatus } from '@/shared/lib/payment-status';

export type SubmitPreorderResult =
    | {
          success: true;
          checkoutUrl?: string;
          preorderId: number;
          error?: never;
      }
    | {
          success: false;
          error: string;
          message?: string;
          errors?: undefined;
          fieldErrors?: ActionFieldErrors;
          preorderId?: number;
      };

function createWebshopService(): WebshopService {
    return new WebshopService(new OrderRepository(), new HttpFinanceApiClient());
}

const executeSubmitPreorder = withMemberAction<
    WebshopPreorderForm,
    WebshopPreorderForm,
    SubmitPreorderResult
>({
    actionName: 'webshop-checkout.actions.ts][submitPreorderAndInitiatePayment',
    honeypot: (formData) => formData.website,
    honeypotErrorMessage: 'Ongeldige aanvraag.',
    rateLimit: {
        key: 'webshop-checkout',
        limit: 5,
        windowSeconds: 300,
        errorMessage: 'Te veel bestelpogingen vanaf dit IP-adres. Probeer het over een paar minuten opnieuw.',
    },
    unauthenticatedErrorMessage: 'Je moet ingelogd zijn om te bestellen.',
    nonMemberErrorMessage: 'Bestellen is alleen voor leden van Salve Mundi.',
    schema: webshopPreorderFormSchema,
    validationErrorMessage: 'Vul alle verplichte velden correct in.',
    fallbackErrorMessage: 'Er is een onverwachte fout opgetreden.',
    handler: async (data, ctx) => {
        const redirectBaseUrl = await ctx.getBaseUrl();
        return createWebshopService().submitPreorderAndInitiatePayment({
            form: data,
            userId: ctx.userId,
            redirectBaseUrl,
        });
    },
});

export async function submitPreorderAndInitiatePayment(
    formData: WebshopPreorderForm
): Promise<SubmitPreorderResult> {
    return executeSubmitPreorder(formData);
}

const preorderStatusInputSchema = z.object({
    preorderId: z.number().int().positive(),
    accessToken: z.string().trim().min(1).max(256).optional(),
    transactionToken: z.string().trim().min(1).max(128).optional(),
});

export interface WebshopPreorderStatusActionResult {
    status: PaymentStatus;
    preorder?: PublicPreorderStatusDTO;
}

export async function getWebshopPreorderStatusAction(
    preorderId: number,
    accessToken?: string,
    transactionToken?: string
): Promise<WebshopPreorderStatusActionResult> {
    const rateLimitResult = await checkRateLimit(
        'webshop-preorder-status',
        30,
        60,
        'Te veel verzoeken. Probeer het later opnieuw.'
    );
    if (!rateLimitResult.success) {
        return { status: 'error' };
    }

    const parsed = preorderStatusInputSchema.safeParse({
        preorderId,
        accessToken,
        transactionToken,
    });
    if (!parsed.success) {
        return { status: 'error' };
    }

    return resolveWebshopPreorderStatus(parsed.data, {
        getPreorderStatus,
        syncPreorderPaymentStatus,
    });
}
