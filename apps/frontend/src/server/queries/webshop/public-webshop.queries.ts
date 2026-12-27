import 'server-only';

import { unstable_noStore as noStore } from 'next/cache';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getCatalogProductsInternal, getProductBySlugInternal } from '@/server/queries/webshop/webshop.queries';
import { fetchPreorderWithLinesDb } from '@/server/internal/webshop/webshop-preorder-db.utils';
import { fetchFinancePaymentStatus } from '@/server/integrations/FinanceApiClient';
import { type WebshopCatalogProduct } from '@salvemundi/validations/schema/webshop.zod';
import { tokensMatchConstantTime } from '@/server/security/token-compare';
import { safeConsoleError } from '@/server/utils/logger';
import { getFeatureFlagSettings } from '@/server/queries/beheer/feature-flags.queries';
import {
    parseFinanceTransactionStatus,
    type FinanceTransactionStatus,
} from '@/shared/lib/payment-status';

export interface PublicPreorderLineDTO {
    id: number;
    product_name_snapshot: string | null;
    variant_label_snapshot: string | null;
    quantity: number;
    unit_price: string;
    custom_field_values: unknown;
}

export interface PublicPreorderStatusDTO {
    id: number;
    status: string | null;
    deposit_paid: boolean | null;
    subtotal_amount: string;
    lines: PublicPreorderLineDTO[];
}

export async function getCatalogProducts(category?: 'clothing' | 'item'): Promise<WebshopCatalogProduct[]> {
    try {
        return await getCatalogProductsInternal(category);
    } catch (error) {
        safeConsoleError('[public-webshop.queries.ts][getCatalogProducts]', error);
        return [];
    }
}

export async function getProductBySlug(slug: string): Promise<WebshopCatalogProduct | null> {
    try {
        return await getProductBySlugInternal(slug);
    } catch (error) {
        safeConsoleError('[public-webshop.queries.ts][getProductBySlug]', error);
        return null;
    }
}

export async function syncPreorderPaymentStatus(
    transactionToken: string
): Promise<FinanceTransactionStatus | null> {
    try {
        if (!transactionToken) return null;
        const response = await fetchFinancePaymentStatus(transactionToken, { timeout: 5000 });
        if (!response?.ok) return null;
        const data = (await response.json().catch(() => null)) as { payment_status?: unknown } | null;
        return parseFinanceTransactionStatus(data?.payment_status);
    } catch (error) {
        safeConsoleError('[public-webshop.queries.ts][syncPreorderPaymentStatus]', error);
        return null;
    }
}

export type PreorderStatusResult =
    | { status: 'ok'; preorder: PublicPreorderStatusDTO }
    | { status: 'not_found' }
    | { status: 'unauthorized' }
    | { status: 'error' };

export async function getPreorderStatus(preorderId: number, accessToken?: string): Promise<PreorderStatusResult> {
    noStore();

    try {
        const preorder = await fetchPreorderWithLinesDb(preorderId);
        if (!preorder) return { status: 'not_found' };

        const session = await getEnrichedSession();
        const isOwner = Boolean(session?.user.id && preorder.user_id === session.user.id);
        const hasValidToken = tokensMatchConstantTime(preorder.access_token, accessToken);

        if (!isOwner && !hasValidToken) {
            return { status: 'unauthorized' };
        }

        return {
            status: 'ok',
            preorder: {
                id: preorder.id,
                status: preorder.status,
                deposit_paid: preorder.deposit_paid,
                subtotal_amount: preorder.subtotal_amount,
                lines: preorder.lines.map((line) => ({
                    id: line.id,
                    product_name_snapshot: line.product_name_snapshot,
                    variant_label_snapshot: line.variant_label_snapshot,
                    quantity: line.quantity,
                    unit_price: line.unit_price,
                    custom_field_values: line.custom_field_values,
                })),
            },
        };
    } catch (error) {
        safeConsoleError('[public-webshop.queries.ts][getPreorderStatus]', error);
        return { status: 'error' };
    }
}

export async function getWebshopSettings(): Promise<{ show: boolean; disabled_message: string }> {
    const settings = await getFeatureFlagSettings('/merch');
    return {
        show: settings.show,
        disabled_message: settings.disabled_message ?? 'De webshop is momenteel gesloten.'
    };
}
