import './mock-db.js';
import { setMockDb } from './mock-db.js';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it } from 'bun:test';
import * as realSchema from '@salvemundi/db/schema';

interface RecordedQuery {
    type: 'select' | 'update';
    table: unknown;
    predicate: unknown;
    setValues?: Record<string, unknown>;
}

const recorded: RecordedQuery[] = [];
let selectResult: unknown[] = [];

const dbDelegate = {
    select: () => ({
        from: (table: unknown) => ({
            where: (predicate: unknown) => {
                recorded.push({
                    type: 'select',
                    table,
                    predicate,
                });
                return {
                    limit: async () => selectResult,
                };
            },
        }),
    }),
    update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
            where: async (predicate: unknown) => {
                recorded.push({
                    type: 'update',
                    table,
                    predicate,
                    setValues: values,
                });
                return [];
            },
        }),
    }),
};

const mocks = {
    recorded,
    setSelectResult: (rows: unknown[]) => {
        selectResult = rows;
    },
    reset: () => {
        recorded.length = 0;
        selectResult = [];
    },
};

const { DbService } = await import('../src/services/db.service.js');

const dialect = new PgDialect();

describe('DbService payment idempotency & transaction lookup', () => {
    beforeEach(() => {
        mocks.reset();
        setMockDb(dbDelegate);
    });

    it('returns false immediately without querying DB when paymentId is empty', async () => {
        expect(await DbService.hasPaymentBeenProcessed('')).toBe(false);
        expect(mocks.recorded).toHaveLength(0);
    });

    it('queries transactions with mollie_id and membership_processed_at IS NOT NULL (never system_logs)', async () => {
        mocks.setSelectResult([]);

        const result = await DbService.hasPaymentBeenProcessed('tr_unprocessed');

        expect(result).toBe(false);
        expect(mocks.recorded).toHaveLength(1);
        expect(mocks.recorded[0].table).toBe(realSchema.transactions);
        expect(mocks.recorded[0].table).not.toBe(realSchema.system_logs);
        const compiled = dialect.sqlToQuery(mocks.recorded[0].predicate as never);
        expect(compiled.sql).toContain('"mollie_id" = $1');
        expect(compiled.sql).toContain('"membership_processed_at" is not null');
        expect(compiled.sql).not.toContain('system_logs');
        expect(compiled.params).toEqual(['tr_unprocessed']);
    });

    it('returns true when transactions.membership_processed_at is non-null', async () => {
        mocks.setSelectResult([{ id: 42 }]);
        expect(await DbService.hasPaymentBeenProcessed('tr_processed')).toBe(true);
    });

    it('markPaymentProcessed stamps membership_processed_at with ISO UTC timestamp where mollie_id matches and membership_processed_at IS NULL', async () => {
        await DbService.markPaymentProcessed('');
        expect(mocks.recorded).toHaveLength(0);

        await DbService.markPaymentProcessed('tr_mark_123');

        expect(mocks.recorded).toHaveLength(1);
        expect(mocks.recorded[0].type).toBe('update');
        expect(mocks.recorded[0].table).toBe(realSchema.transactions);
        expect(typeof mocks.recorded[0].setValues?.membership_processed_at).toBe('string');
        expect(String(mocks.recorded[0].setValues?.membership_processed_at)).toMatch(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
        );
        const compiled = dialect.sqlToQuery(mocks.recorded[0].predicate as never);
        expect(compiled.sql).toContain('"mollie_id" = $1');
        expect(compiled.sql).toContain('"membership_processed_at" is null');
        expect(compiled.params).toEqual(['tr_mark_123']);
    });

    it('getTransactionByMollieId returns null when absent and row when found', async () => {
        mocks.setSelectResult([]);
        expect(await DbService.getTransactionByMollieId('tr_missing')).toBeNull();

        const txRow = { id: 7, mollie_id: 'tr_found', created_at: '2026-05-01T10:00:00.000Z' };
        mocks.setSelectResult([txRow]);
        expect<unknown>(await DbService.getTransactionByMollieId('tr_found')).toEqual(txRow);
    });
});
