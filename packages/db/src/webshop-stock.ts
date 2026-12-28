import { and, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as relations from './relations';
import type * as schema from './schema';
import {
    webshop_preorder_lines,
    webshop_preorders,
    webshop_product_variants,
    webshop_products,
} from './schema';

export interface CancelWebshopPreorderResult {
    cancelled: boolean;
    restoredLines: number;
}

export type WebshopStatusTransitionResult =
    | { allowed: true }
    | { allowed: false; error: string };

export function validateWebshopStatusTransition(
    existingStatus: string | null | undefined,
    nextStatus: string
): WebshopStatusTransitionResult {
    if (nextStatus === 'awaiting_deposit') {
        return {
            allowed: false,
            error: 'Een bestelling kan niet naar wachtend op betaling worden gezet.',
        };
    }

    if (existingStatus === 'cancelled' && nextStatus !== 'cancelled') {
        return {
            allowed: false,
            error: 'Een geannuleerde bestelling kan niet opnieuw worden geactiveerd.',
        };
    }

    return { allowed: true };
}

type DbWithSchema = PostgresJsDatabase<typeof schema & typeof relations>;

interface StockRestoreDbLike {
    transaction<T>(callback: (tx: StockRestoreTxLike) => Promise<T>): Promise<T>;
}

interface StockRestoreTxLike {
    update: DbWithSchema['update'];
    select: DbWithSchema['select'];
}

export async function cancelWebshopPreorderAndRestoreStock(
    dbClient: StockRestoreDbLike,
    preorderId: number,
    nowIso: string = new Date().toISOString()
): Promise<CancelWebshopPreorderResult> {
    return dbClient.transaction(async (tx) => {
        const cancelled = await tx
            .update(webshop_preorders)
            .set({
                status: 'cancelled',
                updated_at: nowIso,
            })
            .where(
                and(
                    eq(webshop_preorders.id, preorderId),
                    or(ne(webshop_preorders.status, 'cancelled'), isNull(webshop_preorders.status))
                )
            )
            .returning({ id: webshop_preorders.id });

        if (cancelled.length === 0) {
            return { cancelled: false, restoredLines: 0 };
        }

        const lines = await tx
            .select({
                product_id: webshop_preorder_lines.product_id,
                variant_id: webshop_preorder_lines.variant_id,
                quantity: webshop_preorder_lines.quantity,
            })
            .from(webshop_preorder_lines)
            .where(eq(webshop_preorder_lines.preorder_id, preorderId));

        for (const line of lines) {
            if (line.product_id) {
                await tx
                    .update(webshop_products)
                    .set({
                        stock_quantity: sql`${webshop_products.stock_quantity} + ${line.quantity}`,
                    })
                    .where(eq(webshop_products.id, line.product_id));
            }
            if (line.variant_id) {
                await tx
                    .update(webshop_product_variants)
                    .set({
                        stock_quantity: sql`${webshop_product_variants.stock_quantity} + ${line.quantity}`,
                    })
                    .where(eq(webshop_product_variants.id, line.variant_id));
            }
        }

        return { cancelled: true, restoredLines: lines.length };
    });
}
