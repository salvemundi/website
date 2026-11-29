import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as SchemaModule from '@salvemundi/db/schema';
import type { Redis } from 'ioredis';

const mocks = vi.hoisted(() => {
    process.env.AZURE_ACTIVE_LID_GROUP_ID = '11111111-1111-1111-1111-111111111111';
    process.env.AZURE_EXPIRED_LID_GROUP_ID = '22222222-2222-2222-2222-222222222222';
    delete process.env.AZURE_MANAGEMENT_SERVICE_URL;
    delete process.env.INTERNAL_SERVICE_TOKEN;

    const insertedLogs: Array<Record<string, unknown>> = [];

    const mockDb = {
        insert: () => ({
            values: async (row: Record<string, unknown>) => {
                insertedLogs.push(row);
                return [];
            },
        }),
    };

    const getUserById = vi.fn();
    const getUserByEntraId = vi.fn();
    const hasPaymentBeenProcessed = vi.fn();
    const getTransactionByMollieId = vi.fn();
    const updateUser = vi.fn();
    const markPaymentProcessed = vi.fn();
    const addGroupMember = vi.fn(async () => undefined);
    const removeGroupMember = vi.fn(async () => undefined);

    return {
        insertedLogs,
        mockDb,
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
});

vi.mock('@salvemundi/db', async () => {
    const schema = await vi.importActual<typeof SchemaModule>('@salvemundi/db/schema');
    return {
        db: mocks.mockDb,
        client: { end: vi.fn() },
        schema,
    };
});

vi.mock('../src/services/db.service.js', () => ({
    DbService: {
        getUserById: mocks.getUserById,
        getUserByEntraId: mocks.getUserByEntraId,
        hasPaymentBeenProcessed: mocks.hasPaymentBeenProcessed,
        getTransactionByMollieId: mocks.getTransactionByMollieId,
        updateUser: mocks.updateUser,
        markPaymentProcessed: mocks.markPaymentProcessed,
    },
}));

vi.mock('../src/services/management.service.js', () => ({
    ManagementService: {
        addGroupMember: mocks.addGroupMember,
        removeGroupMember: mocks.removeGroupMember,
    },
}));

vi.mock('../src/services/token.service.js', () => ({
    TokenService: {
        getAccessToken: vi.fn(async () => 'mock-token'),
    },
}));

vi.mock('../src/services/sync/sync-job.js', () => ({
    SyncJob: {
        syncByEntraId: vi.fn(async () => undefined),
    },
}));

import { AuditService } from '../src/services/audit.service.js';
import { ProvisionWorkerService } from '../src/services/provision-worker.js';

function createSingleBatchRedis(taskPayload: Record<string, unknown>) {
    const zadd = vi.fn(async () => 1);
    const zrem = vi.fn(async () => {
        ProvisionWorkerService.stop();
        return 1;
    });
    let served = false;
    const zrangebyscore = vi.fn(async () => {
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
        (ProvisionWorkerService as unknown as { shouldStop: boolean }).shouldStop = false;
        vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
        vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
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
