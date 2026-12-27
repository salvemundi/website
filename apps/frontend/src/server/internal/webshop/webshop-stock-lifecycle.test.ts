import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
    cancelWebshopPreorderAndRestoreStock,
    validateWebshopStatusTransition,
} from '@salvemundi/db/webshop-stock';
import {
    webshop_preorder_lines,
    webshop_preorders,
    webshop_product_variants,
    webshop_products,
} from '@salvemundi/db/schema';
import { webshopPreorderStatusUpdateSchema } from '@salvemundi/validations/schema/beheer-webshop.zod';

interface FakePreorderState {
    id: number;
    status: string;
    lines: { product_id: number | null; variant_id: number | null; quantity: number }[];
}

interface CapturedSetValues {
    status?: string;
    updated_at?: string;
    stock_quantity?: SQL;
}

interface CapturedUpdate {
    table: 'preorders' | 'products' | 'variants';
    setValues: CapturedSetValues;
    whereSql: string;
    whereParams: unknown[];
}

function createFakeStockDb(state: {
    preorders: Map<number, FakePreorderState>;
    productStock: Map<number, number>;
    variantStock: Map<number, number>;
}) {
    const dialect = new PgDialect();
    const capturedUpdates: CapturedUpdate[] = [];

    const dbClient = {
        transaction: async <T>(callback: (tx: unknown) => Promise<T>): Promise<T> => {
            const tx = {
                update: (table: unknown) => ({
                    set: (values: CapturedSetValues) => ({
                        where: (whereClause: SQL) => {
                            const compiled = dialect.sqlToQuery(whereClause);
                            if (table === webshop_preorders) {
                                capturedUpdates.push({
                                    table: 'preorders',
                                    setValues: values,
                                    whereSql: compiled.sql,
                                    whereParams: compiled.params,
                                });
                                return {
                                    returning: async () => {
                                        const preorder = state.preorders.get(1);
                                        if (!preorder || preorder.status === 'cancelled') {
                                            return [];
                                        }
                                        preorder.status = 'cancelled';
                                        return [{ id: preorder.id }];
                                    },
                                };
                            }
                            if (table === webshop_products) {
                                capturedUpdates.push({
                                    table: 'products',
                                    setValues: values,
                                    whereSql: compiled.sql,
                                    whereParams: compiled.params,
                                });
                                const stockExpr = values.stock_quantity;
                                assert.ok(stockExpr);
                                const stockQuery = dialect.sqlToQuery(stockExpr);
                                const qty = Number(stockQuery.params[0]);
                                const productId = Number(compiled.params[0]);
                                const current = state.productStock.get(productId) ?? 0;
                                state.productStock.set(productId, current + qty);
                                return Promise.resolve();
                            }
                            if (table === webshop_product_variants) {
                                capturedUpdates.push({
                                    table: 'variants',
                                    setValues: values,
                                    whereSql: compiled.sql,
                                    whereParams: compiled.params,
                                });
                                const stockExpr = values.stock_quantity;
                                assert.ok(stockExpr);
                                const stockQuery = dialect.sqlToQuery(stockExpr);
                                const qty = Number(stockQuery.params[0]);
                                const variantId = Number(compiled.params[0]);
                                const current = state.variantStock.get(variantId) ?? 0;
                                state.variantStock.set(variantId, current + qty);
                                return Promise.resolve();
                            }
                            return Promise.resolve();
                        },
                    }),
                }),
                select: () => ({
                    from: (table: unknown) => ({
                        where: async () => {
                            if (table === webshop_preorder_lines) {
                                return state.preorders.get(1)?.lines ?? [];
                            }
                            return [];
                        },
                    }),
                }),
            };

            return callback(tx);
        },
    };

    return {
        dbClient: dbClient as unknown as Parameters<typeof cancelWebshopPreorderAndRestoreStock>[0],
        capturedUpdates,
        dialect,
    };
}

void describe('webshop stock atomic cancellation & status transitions', () => {
    void it('emits atomic WHERE status guard and restores product + variant stock SQL only once', async () => {
        const state = {
            preorders: new Map<number, FakePreorderState>([
                [
                    1,
                    {
                        id: 1,
                        status: 'awaiting_deposit',
                        lines: [{ product_id: 10, variant_id: 20, quantity: 3 }],
                    },
                ],
            ]),
            productStock: new Map<number, number>([[10, 8]]),
            variantStock: new Map<number, number>([[20, 4]]),
        };
        const { dbClient, capturedUpdates, dialect } = createFakeStockDb(state);

        const first = await cancelWebshopPreorderAndRestoreStock(dbClient, 1, '2026-12-27T12:00:00.000Z');
        assert.deepEqual(first, { cancelled: true, restoredLines: 1 });
        assert.equal(state.preorders.get(1)?.status, 'cancelled');
        assert.equal(state.productStock.get(10), 11);
        assert.equal(state.variantStock.get(20), 7);

        const preorderUpdate = capturedUpdates[0];
        assert.equal(preorderUpdate.table, 'preorders');
        assert.equal(preorderUpdate.setValues.status, 'cancelled');
        assert.equal(preorderUpdate.setValues.updated_at, '2026-12-27T12:00:00.000Z');
        assert.match(preorderUpdate.whereSql, /"id" = \$1/);
        assert.match(preorderUpdate.whereSql, /"status" <> \$2/);
        assert.match(preorderUpdate.whereSql, /"status" is null/);
        assert.deepEqual(preorderUpdate.whereParams, [1, 'cancelled']);

        const productUpdate = capturedUpdates[1];
        assert.equal(productUpdate.table, 'products');
        assert.deepEqual(productUpdate.whereParams, [10]);
        assert.ok(productUpdate.setValues.stock_quantity);
        const productSetSql = dialect.sqlToQuery(productUpdate.setValues.stock_quantity);
        assert.match(productSetSql.sql, /"webshop_products"\."stock_quantity" \+ \$1/);
        assert.deepEqual(productSetSql.params, [3]);

        const variantUpdate = capturedUpdates[2];
        assert.equal(variantUpdate.table, 'variants');
        assert.deepEqual(variantUpdate.whereParams, [20]);
        assert.ok(variantUpdate.setValues.stock_quantity);
        const variantSetSql = dialect.sqlToQuery(variantUpdate.setValues.stock_quantity);
        assert.match(variantSetSql.sql, /"webshop_product_variants"\."stock_quantity" \+ \$1/);
        assert.deepEqual(variantSetSql.params, [3]);

        const duplicate = await cancelWebshopPreorderAndRestoreStock(dbClient, 1, '2026-12-27T12:01:00.000Z');
        assert.deepEqual(duplicate, { cancelled: false, restoredLines: 0 });
        assert.equal(state.productStock.get(10), 11);
        assert.equal(state.variantStock.get(20), 7);
        assert.equal(capturedUpdates.filter((u) => u.table === 'products' || u.table === 'variants').length, 2);
    });

    void it('blocks transitioning to awaiting_deposit and reactivating cancelled orders in both schema and transition guard', () => {
        assert.equal(webshopPreorderStatusUpdateSchema.safeParse({ id: 1, status: 'awaiting_deposit' }).success, false);
        assert.equal(webshopPreorderStatusUpdateSchema.safeParse({ id: 1, status: 'completed' }).success, true);
        assert.equal(webshopPreorderStatusUpdateSchema.safeParse({ id: 1, status: 'cancelled' }).success, true);

        assert.equal(validateWebshopStatusTransition('completed', 'awaiting_deposit').allowed, false);
        assert.equal(validateWebshopStatusTransition('cancelled', 'awaiting_deposit').allowed, false);
        assert.equal(validateWebshopStatusTransition('cancelled', 'completed').allowed, false);
        assert.equal(validateWebshopStatusTransition('cancelled', 'cancelled').allowed, true);
        assert.equal(validateWebshopStatusTransition('completed', 'cancelled').allowed, true);
    });
});
