import './mock-db.js';
import { setMockDb } from './mock-db.js';
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import type { Redis } from 'ioredis';

process.env.AZURE_ACTIVE_LID_GROUP_ID = '11111111-1111-1111-1111-111111111111';
process.env.AZURE_EXPIRED_LID_GROUP_ID = '22222222-2222-2222-2222-222222222222';
delete process.env.AZURE_MANAGEMENT_SERVICE_URL;
delete process.env.INTERNAL_SERVICE_TOKEN;

const { DbService } = await import('../src/services/db.service.js');
const { ManagementService } = await import('../src/services/management.service.js');
const { TokenService } = await import('../src/services/token.service.js');
const { SyncJob } = await import('../src/services/sync/sync-job.js');
const { AuditService } = await import('../src/services/audit.service.js');
const { ProvisionWorkerService } = await import('../src/services/provision-worker.js');

const insertedLogs: Array<Record<string, unknown>> = [];

const dbDelegate = {
    insert: () => ({
        values: async (row: Record<string, unknown>) => {
            insertedLogs.push(row);
            return [];
        },
    }),
};

const getUserById = mock();
const getUserByEntraId = mock();
const hasPaymentBeenProcessed = mock();
const getTransactionByMollieId = mock();
const updateUser = mock();
const markPaymentProcessed = mock();
const addGroupMember = mock(async () => undefined);
const removeGroupMember = mock(async () => undefined);

const mocks = {
    insertedLogs,
    getUserById,
    getUserByEntraId,
    hasPaymentBeenProcessed,
    getTransactionByMollieId,
    updateUser,
    markPaymentProcessed,
    addGroupMember,
    removeGroupMember,
    reset: () => {
        insertedLogs.length = 0;
        getUserById.mockReset();
        getUserByEntraId.mockReset();
        hasPaymentBeenProcessed.mockReset();
        getTransactionByMollieId.mockReset();
        updateUser.mockReset();
        markPaymentProcessed.mockReset();
        addGroupMember.mockClear();
        removeGroupMember.mockClear();
    },
};

function createSingleBatchRedis(taskPayload: Record<string, unknown>) {
    const zadd = mock(async () => 1);
    const zrem = mock(async () => {
        ProvisionWorkerService.stop();
        return 1;
    });
    let served = false;
    const zrangebyscore = mock(async () => {
        if (!served) {
            served = true;
            return [JSON.stringify(taskPayload)];
        }
        ProvisionWorkerService.stop();
        return [];
    });

    return {
        redis: { zadd, zrem, zrangebyscore } as unknown as Redis,
        zadd,
        zrem,
    };
}

describe('ProvisionWorkerService', () => {
    beforeEach(() => {
        mocks.reset();
        setMockDb(dbDelegate);
        spyOn(DbService, 'getUserById').mockImplementation(mocks.getUserById as typeof DbService.getUserById);
        spyOn(DbService, 'getUserByEntraId').mockImplementation(mocks.getUserByEntraId as typeof DbService.getUserByEntraId);
        spyOn(DbService, 'hasPaymentBeenProcessed').mockImplementation(mocks.hasPaymentBeenProcessed as typeof DbService.hasPaymentBeenProcessed);
        spyOn(DbService, 'getTransactionByMollieId').mockImplementation(mocks.getTransactionByMollieId as typeof DbService.getTransactionByMollieId);
        spyOn(DbService, 'updateUser').mockImplementation(mocks.updateUser as typeof DbService.updateUser);
        spyOn(DbService, 'markPaymentProcessed').mockImplementation(mocks.markPaymentProcessed as typeof DbService.markPaymentProcessed);
        spyOn(ManagementService, 'addGroupMember').mockImplementation(mocks.addGroupMember);
        spyOn(ManagementService, 'removeGroupMember').mockImplementation(mocks.removeGroupMember);
        spyOn(TokenService, 'getAccessToken').mockImplementation(async () => 'mock-token');
        spyOn(SyncJob, 'syncByEntraId').mockImplementation(async () => undefined);
        (ProvisionWorkerService as unknown as { shouldStop: boolean }).shouldStop = false;
        spyOn(process.stdout, 'write').mockImplementation(() => true);
        spyOn(process.stderr, 'write').mockImplementation(() => true);
    });

    afterEach(() => {
        mock.restore();
    });

    it('skips renewal when hasPaymentBeenProcessed returns true and removes queue item', async () => {
        const { redis, zrem } = createSingleBatchRedis({
            userId: 'user-1',
            paymentId: 'tr_already_done',
            retries: 0,
            maxRetries: 10,
        });

        mocks.getUserById.mockResolvedValue({
            id: 'user-1',
            email: 'lid@salvemundi.nl',
            membership_expiry: '2026-09-01',
            entra_id: null,
        });
        mocks.hasPaymentBeenProcessed.mockResolvedValue(true);

        await ProvisionWorkerService.start(redis);

        expect(mocks.updateUser).not.toHaveBeenCalled();
        expect(mocks.markPaymentProcessed).not.toHaveBeenCalled();
        expect(zrem).toHaveBeenCalledTimes(1);
        expect(mocks.insertedLogs).toHaveLength(0);
    });

    it('handles null transaction from getTransactionByMollieId safely, stamps payment processed, and logs sync.membership.renewed', async () => {
        const { redis, zrem } = createSingleBatchRedis({
            userId: 'user-2',
            paymentId: 'tr_null_tx',
            retries: 0,
            maxRetries: 10,
        });

        mocks.getUserById.mockResolvedValue({
            id: 'user-2',
            email: 'jan@salvemundi.nl',
            membership_expiry: '2026-01-01',
            entra_id: null,
        });
        mocks.hasPaymentBeenProcessed.mockResolvedValue(false);
        mocks.getTransactionByMollieId.mockResolvedValue(null);
        mocks.updateUser.mockResolvedValue({});
        mocks.markPaymentProcessed.mockResolvedValue(undefined);

        await ProvisionWorkerService.start(redis);

        const todayStr = new Date().toISOString().split('T')[0];
        expect(mocks.updateUser).toHaveBeenCalledWith(
            'user-2',
            expect.objectContaining({
                membership_status: 'active',
                status: 'active',
                originele_betaaldatum: todayStr,
            })
        );
        expect(mocks.markPaymentProcessed).toHaveBeenCalledWith('tr_null_tx');
        expect(zrem).toHaveBeenCalledTimes(1);

        expect(mocks.insertedLogs).toHaveLength(1);
        const logRow = mocks.insertedLogs[0];
        expect(logRow.action).toBe('sync.membership.renewed');
        expect(logRow.stream).toBe('health');
        expect(logRow.status).toBe('SUCCESS');
        expect(logRow.resource_label).toBe('user-2');
        expect(JSON.stringify(logRow)).not.toContain('jan@salvemundi.nl');
        expect(logRow.diff).toEqual(
            expect.objectContaining({
                before: { membership_expiry: '2026-01-01' },
                after: expect.objectContaining({ membership_expiry: expect.any(String) }),
            })
        );
    });

    it('uses transaction.created_at when getTransactionByMollieId returns a transaction', async () => {
        const { redis } = createSingleBatchRedis({
            userId: 'user-3',
            paymentId: 'tr_with_tx',
            retries: 0,
            maxRetries: 10,
        });

        mocks.getUserById.mockResolvedValue({
            id: 'user-3',
            email: 'piet@salvemundi.nl',
            membership_expiry: null,
            entra_id: null,
        });
        mocks.hasPaymentBeenProcessed.mockResolvedValue(false);
        mocks.getTransactionByMollieId.mockResolvedValue({
            id: 99,
            mollie_id: 'tr_with_tx',
            created_at: '2026-04-15T14:22:00.000Z',
        });
        mocks.updateUser.mockResolvedValue({});
        mocks.markPaymentProcessed.mockResolvedValue(undefined);

        await ProvisionWorkerService.start(redis);

        expect(mocks.updateUser).toHaveBeenCalledWith(
            'user-3',
            expect.objectContaining({
                originele_betaaldatum: '2026-04-15',
            })
        );
    });

    it('emits sync.membership.renewal_failed alert with redacted secrets when maxRetries is reached', async () => {
        const { redis, zadd, zrem } = createSingleBatchRedis({
            userId: 'user-fail',
            paymentId: 'tr_fail_1',
            retries: 9,
            maxRetries: 10,
        });

        mocks.getUserById.mockRejectedValue(new Error('Request failed with Bearer secret-token-value-12345'));

        await ProvisionWorkerService.start(redis);

        expect(zrem).toHaveBeenCalledTimes(1);
        expect(zadd).not.toHaveBeenCalled();
        expect(mocks.insertedLogs).toHaveLength(1);

        const logRow = mocks.insertedLogs[0];
        expect(logRow.action).toBe('sync.membership.renewal_failed');
        expect(logRow.stream).toBe('alert');
        expect(logRow.outcome).toBe('failure');
        expect(logRow.status).toBe('FAILED');
        expect(JSON.stringify(logRow)).not.toContain('secret-token-value-12345');
    });
});

describe('AuditService PII-safe resource_label', () => {
    beforeEach(() => {
        mocks.reset();
    });

    it('sets resource_label to paymentId and never leaks raw email when firstName and lastName are empty', async () => {
        await AuditService.logMembershipProvisioning('anon@salvemundi.nl', '', '', 'tr_prov_1');

        expect(mocks.insertedLogs).toHaveLength(1);
        const logRow = mocks.insertedLogs[0];
        expect(logRow.action).toBe('sync.membership.provisioned');
        expect(logRow.resource_label).toBe('tr_prov_1');
        expect(JSON.stringify(logRow)).not.toContain('anon@salvemundi.nl');
    });
});
