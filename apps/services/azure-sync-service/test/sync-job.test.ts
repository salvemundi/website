import './mock-db.js';
import { setMockDb } from './mock-db.js';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it } from 'bun:test';

process.env.AZURE_ACTIVE_LID_GROUP_ID = '11111111-1111-1111-1111-111111111111';
process.env.AZURE_EXPIRED_LID_GROUP_ID = '22222222-2222-2222-2222-222222222222';
process.env.ENV_NAME = 'prod';

const insertedLogs: Array<Record<string, unknown>> = [];
const deletePredicates: unknown[] = [];

const dbDelegate = {
    insert: () => ({
        values: async (row: Record<string, unknown>) => {
            insertedLogs.push(row);
            return [];
        },
    }),
    delete: () => ({
        where: (predicate: unknown) => {
            deletePredicates.push(predicate);
            return {
                returning: async () => [],
            };
        },
    }),
};

const mocks = {
    insertedLogs,
    deletePredicates,
    reset: () => {
        insertedLogs.length = 0;
        deletePredicates.length = 0;
    },
};

const { SyncJob } = await import('../src/services/sync/sync-job.js');

const dialect = new PgDialect();

function compileDeletes() {
    return mocks.deletePredicates.map(predicate => dialect.sqlToQuery(predicate as never));
}

describe('SyncJob.logSummary & tiered retention cleanup', () => {
    beforeEach(() => {
        mocks.reset();
        setMockDb(dbDelegate);
    });

    it('emits sync.job.completed (health/SUCCESS) with fingerprint and environment even when there are no moves or errors while executing all 4 tiered cleanup deletes', async () => {
        await SyncJob.logSummary('job-noop', {
            processed: 120,
            movedActiveCount: 0,
            movedExpiredCount: 0,
            errorCount: 0,
            startTime: new Date().toISOString(),
            movedActiveUsers: [],
            movedExpiredUsers: [],
        });

        expect(mocks.insertedLogs).toHaveLength(1);
        expect(mocks.insertedLogs[0]).toMatchObject({
            action: 'sync.job.completed',
            stream: 'health',
            domain: 'sync',
            environment: 'prod',
            status: 'SUCCESS',
            outcome: 'success',
            resource_type: 'sync_job',
            resource_id: 'job-noop',
        });
        expect(typeof mocks.insertedLogs[0].fingerprint).toBe('string');
        expect((mocks.insertedLogs[0].fingerprint as string).length).toBeGreaterThan(0);

        const deleteQueries = compileDeletes();
        expect(deleteQueries).toHaveLength(4);
        expect(deleteQueries.map(q => q.params[0])).toEqual(['telemetry', 'health', 'audit', 'alert']);
    });

    it('emits sync.job.completed (health/SUCCESS) when errorCount === 0 and enforces tiered retention rules', async () => {
        await SyncJob.logSummary('job-ok', {
            processed: 50,
            movedActiveCount: 2,
            movedExpiredCount: 1,
            errorCount: 0,
            startTime: new Date(Date.now() - 1200).toISOString(),
            movedActiveUsers: [{ email: 'a@salvemundi.nl' }, { email: 'b@salvemundi.nl' }],
            movedExpiredUsers: [{ email: 'c@salvemundi.nl' }],
        });

        expect(mocks.insertedLogs).toHaveLength(1);
        expect(mocks.insertedLogs[0]).toMatchObject({
            action: 'sync.job.completed',
            stream: 'health',
            domain: 'sync',
            status: 'SUCCESS',
            outcome: 'success',
            resource_type: 'sync_job',
            resource_id: 'job-ok',
        });

        const deleteQueries = compileDeletes();
        expect(deleteQueries).toHaveLength(4);
        expect(deleteQueries[0].sql).toContain('"created_at" < $2');
        expect(deleteQueries[0].params[0]).toBe('telemetry');
        expect(deleteQueries[1].sql).toContain('"created_at" < $2');
        expect(deleteQueries[1].params[0]).toBe('health');
        expect(deleteQueries[2].sql).toContain('"created_at" < $2');
        expect(deleteQueries[2].params[0]).toBe('audit');
        expect(deleteQueries[3].sql).toContain('"resolved_at" is not null');
        expect(deleteQueries[3].sql).toContain('"resolved_at" < $2');
        expect(deleteQueries[3].sql).not.toContain('"created_at"');
        expect(deleteQueries[3].params[0]).toBe('alert');
    });

    it('emits sync.job.failed (alert/FAILED/failure) when errorCount > 0 and executes retention cleanup', async () => {
        await SyncJob.logSummary('job-err', {
            processed: 10,
            movedActiveCount: 0,
            movedExpiredCount: 0,
            errorCount: 3,
            startTime: new Date().toISOString(),
        });

        expect(mocks.insertedLogs).toHaveLength(1);
        expect(mocks.insertedLogs[0]).toMatchObject({
            action: 'sync.job.failed',
            stream: 'alert',
            domain: 'sync',
            status: 'FAILED',
            outcome: 'failure',
            resource_type: 'sync_job',
            resource_id: 'job-err',
        });
        expect(compileDeletes()).toHaveLength(4);
    });
});
