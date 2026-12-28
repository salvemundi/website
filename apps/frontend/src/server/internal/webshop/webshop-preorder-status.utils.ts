import type { FinanceTransactionStatus, PaymentStatus } from '@/shared/lib/payment-status';
import type {
    PreorderStatusResult,
    PublicPreorderStatusDTO,
} from '@/server/queries/webshop/public-webshop.queries';

export interface WebshopPreorderStatusResolution {
    status: PaymentStatus;
    preorder?: PublicPreorderStatusDTO;
}

export interface WebshopPreorderStatusDeps {
    getPreorderStatus: (
        preorderId: number,
        accessToken?: string
    ) => Promise<PreorderStatusResult>;
    syncPreorderPaymentStatus: (
        transactionToken: string
    ) => Promise<FinanceTransactionStatus | null>;
}

export async function resolveWebshopPreorderStatus(
    input: {
        preorderId: number;
        accessToken?: string;
        transactionToken?: string;
    },
    deps: WebshopPreorderStatusDeps
): Promise<WebshopPreorderStatusResolution> {
    const initialResult = await deps.getPreorderStatus(input.preorderId, input.accessToken);
    if (initialResult.status === 'unauthorized') {
        return { status: 'unauthorized' };
    }
    if (initialResult.status !== 'ok') {
        return { status: 'error' };
    }

    let preorder = initialResult.preorder;
    if (preorder.status === 'completed' || preorder.deposit_paid) {
        return { status: 'paid', preorder };
    }
    if (preorder.status === 'cancelled' || preorder.status === 'canceled') {
        return { status: 'canceled', preorder };
    }

    if (input.transactionToken) {
        const txStatus = await deps.syncPreorderPaymentStatus(input.transactionToken);
        if (txStatus === 'failed' || txStatus === 'expired' || txStatus === 'canceled') {
            return { status: txStatus, preorder };
        }
        if (txStatus === 'paid') {
            const refreshed = await deps.getPreorderStatus(input.preorderId, input.accessToken);
            if (refreshed.status === 'ok') {
                preorder = refreshed.preorder;
            }
            return { status: 'paid', preorder };
        }
    }

    return { status: 'open', preorder };
}
