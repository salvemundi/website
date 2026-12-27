import type { FinancePaymentRequest, FinancePaymentResult } from '@/server/integrations/FinanceApiClient';

export interface KroegentochtPaymentRollbackDeps {
    requestPayment: (request: FinancePaymentRequest) => Promise<FinancePaymentResult>;
    deleteTicketsBySignupId: (signupId: number) => Promise<unknown>;
    deleteSignup: (signupId: number) => Promise<unknown>;
    onPaymentError?: (error: unknown) => void;
    onRollbackError?: (error: unknown) => void;
}

export async function executeKroegentochtPaymentWithRollback(
    signupId: number,
    request: FinancePaymentRequest,
    deps: KroegentochtPaymentRollbackDeps
): Promise<{ success: true; checkoutUrl: string } | { success: false; error: string }> {
    try {
        const paymentData = await deps.requestPayment(request);
        if (paymentData.checkoutUrl) {
            return { success: true, checkoutUrl: paymentData.checkoutUrl };
        }
    } catch (paymentError: unknown) {
        deps.onPaymentError?.(paymentError);
    }

    try {
        await deps.deleteTicketsBySignupId(signupId);
        await deps.deleteSignup(signupId);
    } catch (cleanupError: unknown) {
        deps.onRollbackError?.(cleanupError);
    }

    return { success: false, error: 'Kon betaling niet starten. Probeer het later opnieuw.' };
}
