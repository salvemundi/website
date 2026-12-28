import './mock-db.js';
import { setMockDb } from './mock-db.js';
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { type Redis } from 'ioredis';
import { AZURE_SYNC_FIELDS, azureSyncRunSchema, type AzureSyncField } from '@salvemundi/validations';

process.env.AZURE_ACTIVE_LID_GROUP_ID = '11111111-1111-1111-1111-111111111111';
process.env.AZURE_EXPIRED_LID_GROUP_ID = '22222222-2222-2222-2222-222222222222';

const { SyncLifecycle } = await import('../src/services/sync/sync-lifecycle.js');
const { SyncProcessor } = await import('../src/services/sync/sync-processor.js');
const { SyncJob } = await import('../src/services/sync/sync-job.js');
const { SyncCache } = await import('../src/services/sync/sync-cache.js');
const { ManagementService } = await import('../src/services/management.service.js');
const { GraphService } = await import('../src/services/graph.service.js');
const { DbService } = await import('../src/services/db.service.js');
const { DirectusService } = await import('../src/services/directus.service.js');
const {
    GROUP_ACTIVE_LID,
    GROUP_EXPIRED_LID,
    PUBLIC_COMMITTEES_CACHE_TAG,
    getInitialStatus,
} = await import('../src/services/sync/sync-types.js');
const { revalidateFrontendCache } = await import('../src/services/sync/sync-helpers.js');

function createMockRedis() {
    const store = new Map<string, string>();
    return {
        store,
        redis: {
            get: async (key: string) => store.get(key) ?? null,
            set: async (key: string, value: string, ...args: unknown[]) => {
                if (args.includes('NX') && store.has(key)) {
                    return null;
                }
                store.set(key, value);
                return 'OK';
            },
            del: async (key: string) => {
                store.delete(key);
                return 1;
            },
            zadd: async () => 1,
        } as unknown as Redis,
    };
}

function createAzureUser(overrides: Record<string, unknown> = {}) {
    return {
        id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        displayName: 'Test Lid',
        givenName: 'Test',
        surname: 'Lid',
        mail: 'test.lid@lid.salvemundi.nl',
        userPrincipalName: 'test.lid@lid.salvemundi.nl',
        mobilePhone: '0612345678',
        businessPhones: [],
        jobTitle: '',
        ...overrides,
    };
}

function formatOffsetDate(daysFromToday: number): string {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + daysFromToday);
    return date.toISOString().split('T')[0];
}

describe('azureSyncRunSchema', () => {
    it('preserves forceLink, forceSyncPhotos, and all valid fields', () => {
        const parsed = azureSyncRunSchema.parse({
            fields: [...AZURE_SYNC_FIELDS],
            forceLink: true,
            forceSyncPhotos: true,
            activeOnly: true,
            sendExpiryEmails: false,
            convertUpn: true,
            ignoreGracePeriod: true,
            silent: false,
        });

        expect(parsed.forceLink).toBe(true);
        expect(parsed.forceSyncPhotos).toBe(true);
        expect(parsed.fields).toEqual([...AZURE_SYNC_FIELDS]);
    });

    it('rejects unknown field names', () => {
        const result = azureSyncRunSchema.safeParse({
            fields: ['unknown_field'],
        });
        expect(result.success).toBe(false);
    });
});

describe('SyncLifecycle.handleLifecycle', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    beforeEach(() => {
        setMockDb({
            update: () => ({
                set: () => ({
                    where: async () => [],
                }),
            }),
        });
    });

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it('logs a single clear Azure-lidmaatschapsgroep transition when moving from Leden_Verlopen to Leden_Actief', async () => {
        const addSpy = spyOn(ManagementService, 'addGroupMember').mockResolvedValue(undefined);
        const removeSpy = spyOn(ManagementService, 'removeGroupMember').mockResolvedValue(undefined);
        spies.push(addSpy, removeSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser();
        const ctx = {
            redis,
            status: getInitialStatus(),
            options: {},
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map(),
            membershipCache: new Map(),
            mainMembershipState: new Map([[aUser.id, new Set([GROUP_EXPIRED_LID])]]),
        };

        const changes = await SyncLifecycle.handleLifecycle(
            ctx,
            aUser,
            { id: 'user-1', membership_status: 'expired', membership_expiry: formatOffsetDate(30) },
            formatOffsetDate(30)
        );

        expect(addSpy).toHaveBeenCalledWith(GROUP_ACTIVE_LID, aUser.id);
        expect(removeSpy).toHaveBeenCalledWith(GROUP_EXPIRED_LID, aUser.id);
        expect(changes).toContainEqual({
            field: 'Lidmaatschapsstatus',
            old: 'Verlopen',
            new: 'Actief',
        });
        expect(changes).toContainEqual({
            field: 'Azure-lidmaatschapsgroep',
            old: 'Leden_Verlopen',
            new: 'Leden_Actief',
        });
        expect(ctx.mainMembershipState.get(aUser.id)?.has(GROUP_ACTIVE_LID)).toBe(true);
        expect(ctx.mainMembershipState.get(aUser.id)?.has(GROUP_EXPIRED_LID)).toBe(false);
    });

    it('respects 14-day grace period unless ignoreGracePeriod is true', async () => {
        const addSpy = spyOn(ManagementService, 'addGroupMember').mockResolvedValue(undefined);
        const removeSpy = spyOn(ManagementService, 'removeGroupMember').mockResolvedValue(undefined);
        spies.push(addSpy, removeSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser();
        const recentExpiry = formatOffsetDate(-5);

        const ctxGrace = {
            redis,
            status: getInitialStatus(),
            options: { ignoreGracePeriod: false },
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map(),
            membershipCache: new Map(),
            mainMembershipState: new Map([[aUser.id, new Set([GROUP_ACTIVE_LID])]]),
        };

        const graceChanges = await SyncLifecycle.handleLifecycle(
            ctxGrace,
            aUser,
            { id: 'user-1', membership_status: 'expired', membership_expiry: recentExpiry },
            recentExpiry
        );

        expect(addSpy).not.toHaveBeenCalled();
        expect(removeSpy).not.toHaveBeenCalled();
        expect(graceChanges).toHaveLength(0);

        const ctxIgnoreGrace = {
            ...ctxGrace,
            options: { ignoreGracePeriod: true },
        };

        const forcedChanges = await SyncLifecycle.handleLifecycle(
            ctxIgnoreGrace,
            aUser,
            { id: 'user-1', membership_status: 'expired', membership_expiry: recentExpiry },
            recentExpiry
        );

        expect(removeSpy).toHaveBeenCalledWith(GROUP_ACTIVE_LID, aUser.id);
        expect(addSpy).toHaveBeenCalledWith(GROUP_EXPIRED_LID, aUser.id);
        expect(forcedChanges).toContainEqual({
            field: 'Azure-lidmaatschapsgroep',
            old: 'Leden_Actief',
            new: 'Leden_Verlopen',
        });
    });

    it('handles users in both groups cleanly', async () => {
        const addSpy = spyOn(ManagementService, 'addGroupMember').mockResolvedValue(undefined);
        const removeSpy = spyOn(ManagementService, 'removeGroupMember').mockResolvedValue(undefined);
        spies.push(addSpy, removeSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser();
        const ctx = {
            redis,
            status: getInitialStatus(),
            options: {},
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map(),
            membershipCache: new Map(),
            mainMembershipState: new Map([[aUser.id, new Set([GROUP_ACTIVE_LID, GROUP_EXPIRED_LID])]]),
        };

        const changes = await SyncLifecycle.handleLifecycle(
            ctx,
            aUser,
            { id: 'user-1', membership_status: 'active', membership_expiry: formatOffsetDate(10) },
            formatOffsetDate(10)
        );

        expect(addSpy).not.toHaveBeenCalled();
        expect(removeSpy).toHaveBeenCalledWith(GROUP_EXPIRED_LID, aUser.id);
        expect(changes).toEqual([
            {
                field: 'Azure-lidmaatschapsgroep',
                old: 'Leden_Actief & Leden_Verlopen',
                new: 'Leden_Actief',
            },
        ]);
    });
});

describe('SyncProcessor.syncUserOptimized', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it('links an unlinked user from userCacheByEmail when forceLink is enabled', async () => {
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        const flagSpy = spyOn(DbService, 'isFlagActive').mockResolvedValue(false);
        spies.push(updateSpy, flagSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser();
        const unlinkedUser = {
            id: 'db-user-1',
            email: 'test.lid@lid.salvemundi.nl',
            entra_id: null,
            status: 'active',
            provider: 'microsoft',
            external_identifier: 'test.lid@lid.salvemundi.nl',
            emailverified: true,
            phone_number: '0612345678',
            date_of_birth: null,
            membership_expiry: null,
            originele_betaaldatum: null,
            membership_status: 'active',
            avatar: null,
        } as never;

        const ctx = {
            redis,
            status: getInitialStatus(),
            options: { fields: ['status'] as AzureSyncField[], forceLink: true },
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map(),
            userCacheByEmail: new Map([['test.lid@lid.salvemundi.nl', unlinkedUser]]),
            membershipCache: new Map(),
            membershipMap: new Map(),
            mainMembershipState: new Map(),
        };

        await SyncProcessor.syncUserOptimized(ctx, aUser);

        expect(flagSpy).not.toHaveBeenCalled();
        expect(updateSpy).toHaveBeenCalledTimes(1);
        expect(updateSpy).toHaveBeenCalledWith('db-user-1', {
            entra_id: aUser.id,
            provider: 'microsoft',
            external_identifier: 'test.lid@lid.salvemundi.nl',
        });
        expect(ctx.userCacheByEntra.get(aUser.id)).toBeDefined();
        expect(ctx.status.successfulUsers[0]?.changes).toContainEqual({
            field: 'Entra-koppeling',
            old: 'Geen Entra ID',
            new: aUser.id,
        });
    });

    it('skips DB update when all fields are already in sync', async () => {
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(updateSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser({
            mobilePhone: '0612345678',
            customSecurityAttributes: {
                SalveMundiLidmaatschap: {
                    Geboortedatum: '2000-05-10',
                    OrigineleBetaalDatumStr: '2024-09-01',
                },
            },
        });

        const existingUser = {
            id: 'db-user-2',
            email: 'test.lid@lid.salvemundi.nl',
            entra_id: aUser.id,
            status: 'active',
            provider: 'microsoft',
            external_identifier: 'test.lid@lid.salvemundi.nl',
            emailverified: true,
            phone_number: '0612345678',
            date_of_birth: '2000-05-10',
            originele_betaaldatum: '2024-09-01',
            membership_expiry: null,
            membership_status: 'active',
            avatar: 'avatar-id',
        } as never;

        const ctx = {
            redis,
            status: getInitialStatus(),
            options: { fields: ['status', 'phone_number', 'geboortedatum', 'originele_betaaldatum'] as AzureSyncField[] },
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map([[aUser.id, existingUser]]),
            membershipCache: new Map(),
            membershipMap: new Map(),
            mainMembershipState: new Map(),
        };

        await SyncProcessor.syncUserOptimized(ctx, aUser);

        expect(updateSpy).not.toHaveBeenCalled();
        expect(ctx.status.successCount).toBe(0);
    });

    it('uploads profile photo once and skips identical photo unless forceSyncPhotos is true', async () => {
        const uploadSpy = spyOn(DirectusService, 'uploadUserAvatar').mockResolvedValue('file-1');
        spies.push(uploadSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser();
        const photoBuffer = Buffer.from('same-image-bytes');

        const existingUser = {
            id: 'db-user-3',
            email: 'test.lid@lid.salvemundi.nl',
            entra_id: aUser.id,
            status: 'active',
            provider: 'microsoft',
            external_identifier: 'test.lid@lid.salvemundi.nl',
            emailverified: true,
            avatar: 'existing-avatar-id',
        } as never;

        const baseCtx = {
            redis,
            status: getInitialStatus(),
            options: { fields: ['profile_photo'] as Array<'profile_photo'>, forceSyncPhotos: false },
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map([[aUser.id, existingUser]]),
            membershipCache: new Map(),
            membershipMap: new Map(),
            mainMembershipState: new Map(),
            photoCache: new Map([[aUser.id, { buffer: photoBuffer, contentType: 'image/jpeg' }]]),
        };

        await SyncProcessor.syncUserOptimized(baseCtx, aUser);
        expect(uploadSpy).toHaveBeenCalledTimes(1);

        await SyncProcessor.syncUserOptimized({ ...baseCtx, status: getInitialStatus() }, aUser);
        expect(uploadSpy).toHaveBeenCalledTimes(1);

        await SyncProcessor.syncUserOptimized(
            { ...baseCtx, status: getInitialStatus(), options: { fields: ['profile_photo'], forceSyncPhotos: true } },
            aUser
        );
        expect(uploadSpy).toHaveBeenCalledTimes(2);
    });

    it('records newly created users once in createdUsers with all changes without double-counting in successfulUsers', async () => {
        const aUser = createAzureUser();
        const createSpy = spyOn(DbService, 'createUser').mockResolvedValue({
            id: 'new-db-user',
            email: aUser.mail,
            entra_id: aUser.id,
            status: 'active',
            provider: 'microsoft',
            external_identifier: aUser.mail,
            emailverified: true,
            avatar: null,
        } as never);
        const uploadSpy = spyOn(DirectusService, 'uploadUserAvatar').mockResolvedValue('file-new');
        spies.push(createSpy, uploadSpy);

        const { redis } = createMockRedis();
        const ctx = {
            redis,
            status: getInitialStatus(),
            options: { fields: ['profile_photo'] as AzureSyncField[] },
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map(),
            userCacheByEmail: new Map(),
            membershipCache: new Map(),
            membershipMap: new Map(),
            mainMembershipState: new Map(),
            photoCache: new Map([[aUser.id, { buffer: Buffer.from('new-photo'), contentType: 'image/jpeg' }]]),
        };

        await SyncProcessor.syncUserOptimized(ctx, aUser);

        expect(ctx.status.createdCount).toBe(1);
        expect(ctx.status.createdUsers).toHaveLength(1);
        expect(ctx.status.createdUsers[0]?.changes).toContainEqual({
            field: 'Account',
            old: 'Bestaat niet',
            new: 'Nieuw lid aangemaakt',
        });
        expect(ctx.status.createdUsers[0]?.changes).toContainEqual({
            field: 'Profielfoto',
            old: 'Geen',
            new: 'Bijgewerkt vanuit Azure',
        });
        expect(ctx.status.successCount).toBe(0);
        expect(ctx.status.successfulUsers).toHaveLength(0);
    });
});

describe('SyncJob.syncByEntraId', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it('uses resolved actualEntraId without bulk cache loads and respects activeOnly exclusion', async () => {
        const directusUserId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
        const actualEntraId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
        const aUser = createAzureUser({ id: actualEntraId });

        const getByEntraSpy = spyOn(DbService, 'getUserByEntraId').mockResolvedValue(null);
        const getByIdSpy = spyOn(DbService, 'getUserById').mockResolvedValue({
            id: directusUserId,
            entra_id: actualEntraId,
            email: aUser.mail,
        } as never);
        const getCommitteesSpy = spyOn(SyncCache, 'getCommittees').mockResolvedValue({
            committees: [],
            committeeCache: new Map(),
            committeeByIdCache: new Map(),
        });
        const getUsersBulkSpy = spyOn(SyncCache, 'getUsers');
        const getMembershipsBulkSpy = spyOn(SyncCache, 'getMemberships');
        const getMainMembershipBulkSpy = spyOn(SyncCache, 'getMainMembershipState');
        const getFlagSpy = spyOn(DbService, 'isFlagActive').mockResolvedValue(false);
        const getCommitteeMembersSpy = spyOn(DbService, 'getCommitteeMembers').mockResolvedValue([]);
        const getGraphUserSpy = spyOn(GraphService, 'getUser').mockResolvedValue(aUser);
        const getUserGroupsSpy = spyOn(GraphService, 'getUserGroups').mockResolvedValue([
            { id: GROUP_EXPIRED_LID, displayName: 'Leden_Verlopen' },
        ]);

        spies.push(
            getByEntraSpy,
            getByIdSpy,
            getCommitteesSpy,
            getUsersBulkSpy,
            getMembershipsBulkSpy,
            getMainMembershipBulkSpy,
            getFlagSpy,
            getCommitteeMembersSpy,
            getGraphUserSpy,
            getUserGroupsSpy
        );

        const { redis, store } = createMockRedis();
        await SyncJob.syncByEntraId(redis, directusUserId, 'token', { activeOnly: true, fields: ['status'] });

        expect(getGraphUserSpy).toHaveBeenCalledWith(actualEntraId);
        expect(getUsersBulkSpy).not.toHaveBeenCalled();
        expect(getMembershipsBulkSpy).not.toHaveBeenCalled();
        expect(getMainMembershipBulkSpy).not.toHaveBeenCalled();

        const savedStatus = JSON.parse(store.get('v7:sync:status') ?? '{}') as {
            jobId?: string;
            excludedCount?: number;
            excludedUsers?: { email: string }[];
            status?: string;
        };
        expect(savedStatus.jobId).toBe(`single-${actualEntraId}`);
        expect(savedStatus.status).toBe('completed');
        expect(savedStatus.excludedCount).toBe(1);
        expect(savedStatus.excludedUsers).toEqual([{ email: aUser.mail }]);
    });

    it('does not overwrite an active bulk sync status and skips unused group queries for photo-only sync', async () => {
        const entraId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
        const aUser = createAzureUser({ id: entraId });
        const dbUser = {
            id: 'db-photo-user',
            entra_id: entraId,
            email: aUser.mail,
            status: 'active',
            provider: 'microsoft',
            external_identifier: aUser.mail,
            emailverified: true,
            avatar: 'existing-avatar',
        } as never;

        const getByEntraSpy = spyOn(DbService, 'getUserByEntraId').mockResolvedValue(dbUser);
        const getCommitteesSpy = spyOn(SyncCache, 'getCommittees');
        const getFlagSpy = spyOn(DbService, 'isFlagActive');
        const getCommitteeMembersSpy = spyOn(DbService, 'getCommitteeMembers');
        const getGraphUserSpy = spyOn(GraphService, 'getUser').mockResolvedValue(aUser);
        const getUserGroupsSpy = spyOn(GraphService, 'getUserGroups');
        const getUserPhotoSpy = spyOn(GraphService, 'getUserPhoto').mockResolvedValue(null);

        spies.push(
            getByEntraSpy,
            getCommitteesSpy,
            getFlagSpy,
            getCommitteeMembersSpy,
            getGraphUserSpy,
            getUserGroupsSpy,
            getUserPhotoSpy
        );

        const { redis, store } = createMockRedis();
        const activeBulkStatus = {
            ...getInitialStatus(),
            jobId: 'bulk-123',
            active: true,
            status: 'running',
            total: 200,
            processed: 50,
            lastHeartbeat: new Date().toISOString(),
        };
        store.set('v7:sync:status', JSON.stringify(activeBulkStatus));

        await SyncJob.syncByEntraId(redis, entraId, 'token', { fields: ['profile_photo'] });

        expect(getCommitteesSpy).not.toHaveBeenCalled();
        expect(getFlagSpy).not.toHaveBeenCalled();
        expect(getCommitteeMembersSpy).not.toHaveBeenCalled();
        expect(getUserGroupsSpy).not.toHaveBeenCalled();

        const persisted = JSON.parse(store.get('v7:sync:status') ?? '{}') as { jobId?: string; active?: boolean; processed?: number };
        expect(persisted.jobId).toBe('bulk-123');
        expect(persisted.active).toBe(true);
        expect(persisted.processed).toBe(50);
    });

    it('detects committee-owner-only memberships via getUserOwnedGroups', async () => {
        const entraId = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
        const aUser = createAzureUser({ id: entraId });
        const dbUser = {
            id: 'db-owner-user',
            entra_id: entraId,
            email: aUser.mail,
            status: 'active',
            provider: 'microsoft',
            external_identifier: aUser.mail,
            emailverified: true,
            avatar: 'avatar',
        } as never;
        const committee = { id: 42, name: 'ICT', azure_group_id: 'group-ict', is_visible: true } as never;

        const getByEntraSpy = spyOn(DbService, 'getUserByEntraId').mockResolvedValue(dbUser);
        const getCommitteesSpy = spyOn(SyncCache, 'getCommittees').mockResolvedValue({
            committees: [committee],
            committeeCache: new Map([['group-ict', committee]]),
            committeeByIdCache: new Map([[42, committee]]),
        });
        const getCommitteeMembersSpy = spyOn(DbService, 'getCommitteeMembers').mockResolvedValue([]);
        const addMemberSpy = spyOn(DbService, 'addMemberToCommittee').mockResolvedValue({} as never);
        const getGraphUserSpy = spyOn(GraphService, 'getUser').mockResolvedValue(aUser);
        const getUserGroupsSpy = spyOn(GraphService, 'getUserGroups').mockResolvedValue([]);
        const getUserOwnedGroupsSpy = spyOn(GraphService, 'getUserOwnedGroups').mockResolvedValue([
            { id: 'group-ict', displayName: 'ICT' },
        ]);

        spies.push(
            getByEntraSpy,
            getCommitteesSpy,
            getCommitteeMembersSpy,
            addMemberSpy,
            getGraphUserSpy,
            getUserGroupsSpy,
            getUserOwnedGroupsSpy
        );

        const { redis } = createMockRedis();
        await SyncJob.syncByEntraId(redis, entraId, 'token', { fields: ['committees'] });

        expect(addMemberSpy).toHaveBeenCalledWith('db-owner-user', 42, true);
    });
});

describe('GraphService & ManagementService resilience', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it('paginates getUserGroups across @odata.nextLink and retries 429 responses', async () => {
        let callCount = 0;
        const fakeClient = {
            api: (path: string) => ({
                select: () => ({
                    top: () => ({
                        get: async () => {
                            callCount++;
                            if (callCount === 1) {
                                throw Object.assign(new Error('Too Many Requests'), { statusCode: 429, headers: { 'retry-after': '0' } });
                            }
                            return {
                                value: [{ id: 'g-1', displayName: 'Group 1' }],
                                '@odata.nextLink': 'https://graph.microsoft.com/v1.0/next-page',
                            };
                        },
                    }),
                }),
                get: async () => {
                    expect(path).toBe('https://graph.microsoft.com/v1.0/next-page');
                    return {
                        value: [{ id: 'g-2', displayName: 'Group 2' }],
                    };
                },
            }),
        };

        const clientSpy = spyOn(GraphService as unknown as { getClient: () => unknown }, 'getClient').mockReturnValue(fakeClient);
        spies.push(clientSpy);

        const groups = await GraphService.getUserGroups('user-paginated');
        expect(callCount).toBe(2);
        expect(groups).toEqual([
            { id: 'g-1', displayName: 'Group 1' },
            { id: 'g-2', displayName: 'Group 2' },
        ]);
    });

    it('retries throttled sub-requests in getUserPhotosBatch and reads lowercase content-type', async () => {
        let batchCalls = 0;
        const encoded = Buffer.from('photo-bytes').toString('base64');
        const fakeClient = {
            api: () => ({
                post: async (body: { requests: { id: string }[] }) => {
                    batchCalls++;
                    if (batchCalls === 1) {
                        return {
                            responses: [
                                { id: body.requests[0].id, status: 429, body: '', headers: { 'retry-after': '0' } },
                            ],
                        };
                    }
                    return {
                        responses: [
                            { id: body.requests[0].id, status: 200, body: encoded, headers: { 'content-type': 'image/png' } },
                        ],
                    };
                },
            }),
        };

        const clientSpy = spyOn(GraphService as unknown as { getClient: () => unknown }, 'getClient').mockReturnValue(fakeClient);
        spies.push(clientSpy);

        const photos = await GraphService.getUserPhotosBatch(['u-1']);
        expect(batchCalls).toBe(2);
        expect(photos.get('u-1')?.contentType).toBe('image/png');
        expect(photos.get('u-1')?.buffer.toString()).toBe('photo-bytes');
    });

    it('retries transient 503 responses in ManagementService.addGroupMember', async () => {
        let fetchCalls = 0;
        const originalFetch = globalThis.fetch;
        const originalMgmtUrl = process.env.AZURE_MANAGEMENT_SERVICE_URL;
        process.env.AZURE_MANAGEMENT_SERVICE_URL = 'http://management-service:3004';
        globalThis.fetch = (async () => {
            fetchCalls++;
            if (fetchCalls === 1) {
                return new Response(JSON.stringify({ error: 'busy' }), {
                    status: 503,
                    headers: { 'retry-after': '0' },
                });
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as unknown as typeof fetch;

        try {
            await ManagementService.addGroupMember('group-1', 'user-1');
            expect(fetchCalls).toBe(2);
        } finally {
            globalThis.fetch = originalFetch;
            if (originalMgmtUrl === undefined) {
                delete process.env.AZURE_MANAGEMENT_SERVICE_URL;
            } else {
                process.env.AZURE_MANAGEMENT_SERVICE_URL = originalMgmtUrl;
            }
        }
    });
});

describe('SyncProcessor jobTitle -> title sync', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    function createExistingDbUser(overrides: Record<string, unknown> = {}) {
        return {
            id: 'db-board-1',
            email: 'test.lid@lid.salvemundi.nl',
            entra_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            status: 'active',
            provider: 'microsoft',
            external_identifier: 'test.lid@lid.salvemundi.nl',
            emailverified: true,
            phone_number: '0612345678',
            date_of_birth: null,
            membership_expiry: null,
            originele_betaaldatum: null,
            membership_status: 'active',
            avatar: null,
            title: null,
            ...overrides,
        } as never;
    }

    function createSyncCtx(redis: Redis, userMapEntries: Array<[string, never]> = []) {
        return {
            redis,
            status: getInitialStatus(),
            options: { fields: ['status'] as AzureSyncField[] },
            token: 'token',
            isUpnConversionEnabled: false,
            committeeCache: new Map(),
            ownerCache: new Map(),
            userCacheByEntra: new Map(userMapEntries),
            membershipCache: new Map(),
            membershipMap: new Map(),
            mainMembershipState: new Map(),
        };
    }

    it('sets trimmed title when creating a new user with jobTitle', async () => {
        const createSpy = spyOn(DbService, 'createUser').mockImplementation(async (data) => data as never);
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(createSpy, updateSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser({ jobTitle: '  Voorzitter  ' });
        const ctx = createSyncCtx(redis);

        await SyncProcessor.syncUserOptimized(ctx, aUser);

        expect(createSpy).toHaveBeenCalledTimes(1);
        expect(createSpy.mock.calls[0]?.[0]).toMatchObject({
            title: 'Voorzitter',
        });
        expect(updateSpy).not.toHaveBeenCalled();
    });

    it('updates title when jobTitle changes in Azure', async () => {
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(updateSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser({ jobTitle: '  Voorzitter  ' });
        const existingUser = createExistingDbUser({ title: 'Secretaris' });
        const ctx = createSyncCtx(redis, [[aUser.id, existingUser]]);

        await SyncProcessor.syncUserOptimized(ctx, aUser);

        expect(updateSpy).toHaveBeenCalledTimes(1);
        expect(updateSpy).toHaveBeenCalledWith('db-board-1', { title: 'Voorzitter' });
        expect(ctx.status.successfulUsers[0]?.changes).toContainEqual({
            field: 'Functietitel',
            old: 'Secretaris',
            new: 'Voorzitter',
        });
    });

    it('clears title to null when jobTitle is empty, whitespace-only, or null in Azure', async () => {
        for (const clearedJobTitle of [null, '', '   ', undefined]) {
            const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
            spies.push(updateSpy);

            const { redis } = createMockRedis();
            const aUser = createAzureUser({ jobTitle: clearedJobTitle });
            const existingUser = createExistingDbUser({ title: 'Penningmeester' });
            const ctx = createSyncCtx(redis, [[aUser.id, existingUser]]);

            await SyncProcessor.syncUserOptimized(ctx, aUser);

            expect(updateSpy).toHaveBeenCalledTimes(1);
            expect(updateSpy).toHaveBeenCalledWith('db-board-1', { title: null });
            expect(ctx.status.successfulUsers[0]?.changes).toContainEqual({
                field: 'Functietitel',
                old: 'Penningmeester',
                new: 'Leeg',
            });
            updateSpy.mockRestore();
        }
    });

    it('skips DB update when title is already synchronized', async () => {
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(updateSpy);

        const { redis } = createMockRedis();
        const aUser = createAzureUser({ jobTitle: 'Commissaris Intern' });
        const existingUser = createExistingDbUser({ title: 'Commissaris Intern' });
        const ctx = createSyncCtx(redis, [[aUser.id, existingUser]]);

        await SyncProcessor.syncUserOptimized(ctx, aUser);

        expect(updateSpy).not.toHaveBeenCalled();
        expect(ctx.status.successfulUsers).toHaveLength(0);
    });

    it('posts tags to Next.js /api/revalidate with Bearer auth via revalidateFrontendCache', async () => {
        const originalFetch = globalThis.fetch;
        const originalNextUrl = process.env.NEXT_APP_INTERNAL_URL;
        const originalToken = process.env.INTERNAL_SERVICE_TOKEN;
        const requests: Array<{ url: string; method?: string; auth?: string; body?: string }> = [];

        process.env.NEXT_APP_INTERNAL_URL = 'http://frontend:3000/';
        process.env.INTERNAL_SERVICE_TOKEN = 'secret-internal-token';
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const headers = init?.headers as Record<string, string> | undefined;
            requests.push({
                url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
                method: init?.method,
                auth: headers?.Authorization,
                body: typeof init?.body === 'string' ? init.body : undefined,
            });
            return new Response(JSON.stringify({ success: true }), { status: 200 });
        }) as unknown as typeof fetch;

        try {
            await revalidateFrontendCache([PUBLIC_COMMITTEES_CACHE_TAG]);
            expect(requests).toEqual([
                {
                    url: 'http://frontend:3000/api/revalidate',
                    method: 'POST',
                    auth: 'Bearer secret-internal-token',
                    body: JSON.stringify({ tags: [PUBLIC_COMMITTEES_CACHE_TAG] }),
                },
            ]);
        } finally {
            globalThis.fetch = originalFetch;
            if (originalNextUrl === undefined) {
                delete process.env.NEXT_APP_INTERNAL_URL;
            } else {
                process.env.NEXT_APP_INTERNAL_URL = originalNextUrl;
            }
            if (originalToken === undefined) {
                delete process.env.INTERNAL_SERVICE_TOKEN;
            } else {
                process.env.INTERNAL_SERVICE_TOKEN = originalToken;
            }
        }
    });
});

describe('DirectusService.uploadUserAvatar', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it('fails loudly when DIRECTUS_SERVICE_URL/DIRECTUS_URL or DIRECTUS_STATIC_TOKEN is missing', async () => {
        const origServiceUrl = process.env.DIRECTUS_SERVICE_URL;
        const origUrl = process.env.DIRECTUS_URL;
        const origToken = process.env.DIRECTUS_STATIC_TOKEN;
        delete process.env.DIRECTUS_SERVICE_URL;
        delete process.env.DIRECTUS_URL;
        delete process.env.DIRECTUS_STATIC_TOKEN;

        try {
            let caught: unknown = null;
            try {
                await DirectusService.uploadUserAvatar('user-1', Buffer.from('img'), 'avatar.jpg', 'image/jpeg');
            } catch (error) {
                caught = error;
            }
            expect(caught).toBeInstanceOf(Error);
            expect((caught as Error).message).toContain('DIRECTUS_SERVICE_URL');
        } finally {
            if (origServiceUrl !== undefined) process.env.DIRECTUS_SERVICE_URL = origServiceUrl;
            if (origUrl !== undefined) process.env.DIRECTUS_URL = origUrl;
            if (origToken !== undefined) process.env.DIRECTUS_STATIC_TOKEN = origToken;
        }
    });

    it('uploads avatar via fetch POST /files and persists fileId via DbService.updateUser', async () => {
        const origFetch = globalThis.fetch;
        const origServiceUrl = process.env.DIRECTUS_SERVICE_URL;
        const origToken = process.env.DIRECTUS_STATIC_TOKEN;
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(updateSpy);

        let capturedUrl = '';
        let capturedMethod = '';
        let capturedAuth = '';
        let capturedFormData: FormData | undefined;

        process.env.DIRECTUS_SERVICE_URL = 'http://directus:8055/';
        process.env.DIRECTUS_STATIC_TOKEN = 'directus-static-secret';
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            capturedUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
            capturedMethod = init?.method ?? '';
            const headers = init?.headers as Record<string, string> | undefined;
            capturedAuth = headers?.Authorization ?? '';
            capturedFormData = init?.body as FormData;
            return new Response(JSON.stringify({ data: { id: 'uploaded-file-123' } }), { status: 200 });
        }) as unknown as typeof fetch;

        try {
            const fileId = await DirectusService.uploadUserAvatar(
                'user-42',
                Buffer.from('avatar-bytes'),
                'avatar_42.jpg',
                'image/jpeg'
            );

            expect(fileId).toBe('uploaded-file-123');
            expect(capturedUrl).toBe('http://directus:8055/files');
            expect(capturedMethod).toBe('POST');
            expect(capturedAuth).toBe('Bearer directus-static-secret');
            expect(capturedFormData).toBeInstanceOf(FormData);
            expect(updateSpy).toHaveBeenCalledWith('user-42', { avatar: 'uploaded-file-123' });
        } finally {
            globalThis.fetch = origFetch;
            if (origServiceUrl === undefined) {
                delete process.env.DIRECTUS_SERVICE_URL;
            } else {
                process.env.DIRECTUS_SERVICE_URL = origServiceUrl;
            }
            if (origToken === undefined) {
                delete process.env.DIRECTUS_STATIC_TOKEN;
            } else {
                process.env.DIRECTUS_STATIC_TOKEN = origToken;
            }
        }
    });

    it('supports data[0].id response shape and DIRECTUS_URL fallback with trailing slashes', async () => {
        const origFetch = globalThis.fetch;
        const origServiceUrl = process.env.DIRECTUS_SERVICE_URL;
        const origUrl = process.env.DIRECTUS_URL;
        const origToken = process.env.DIRECTUS_STATIC_TOKEN;
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(updateSpy);

        let capturedUrl = '';
        delete process.env.DIRECTUS_SERVICE_URL;
        process.env.DIRECTUS_URL = 'http://directus-fallback:8055///';
        process.env.DIRECTUS_STATIC_TOKEN = 'directus-static-secret';
        globalThis.fetch = (async (input: RequestInfo | URL) => {
            capturedUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
            return new Response(JSON.stringify({ data: [{ id: 'uploaded-array-456' }] }), { status: 201 });
        }) as unknown as typeof fetch;

        try {
            const fileId = await DirectusService.uploadUserAvatar(
                'user-43',
                Buffer.from('avatar-bytes'),
                'avatar_43.jpg',
                'image/jpeg'
            );

            expect(fileId).toBe('uploaded-array-456');
            expect(capturedUrl).toBe('http://directus-fallback:8055/files');
            expect(updateSpy).toHaveBeenCalledWith('user-43', { avatar: 'uploaded-array-456' });
        } finally {
            globalThis.fetch = origFetch;
            if (origServiceUrl === undefined) {
                delete process.env.DIRECTUS_SERVICE_URL;
            } else {
                process.env.DIRECTUS_SERVICE_URL = origServiceUrl;
            }
            if (origUrl === undefined) {
                delete process.env.DIRECTUS_URL;
            } else {
                process.env.DIRECTUS_URL = origUrl;
            }
            if (origToken === undefined) {
                delete process.env.DIRECTUS_STATIC_TOKEN;
            } else {
                process.env.DIRECTUS_STATIC_TOKEN = origToken;
            }
        }
    });

    it('throws without updating DB on non-2xx HTTP status, missing data.id, or missing DIRECTUS_STATIC_TOKEN', async () => {
        const origFetch = globalThis.fetch;
        const origServiceUrl = process.env.DIRECTUS_SERVICE_URL;
        const origUrl = process.env.DIRECTUS_URL;
        const origToken = process.env.DIRECTUS_STATIC_TOKEN;
        const updateSpy = spyOn(DbService, 'updateUser').mockResolvedValue({} as never);
        spies.push(updateSpy);

        try {
            process.env.DIRECTUS_SERVICE_URL = 'http://directus:8055';
            delete process.env.DIRECTUS_STATIC_TOKEN;

            let tokenErr: unknown = null;
            try {
                await DirectusService.uploadUserAvatar('user-44', Buffer.from('x'), 'a.jpg', 'image/jpeg');
            } catch (error) {
                tokenErr = error;
            }
            expect(tokenErr).toBeInstanceOf(Error);
            expect((tokenErr as Error).message).toContain('DIRECTUS_STATIC_TOKEN');

            process.env.DIRECTUS_STATIC_TOKEN = 'secret-token';
            globalThis.fetch = (async () => new Response('Forbidden', { status: 403 })) as unknown as typeof fetch;

            let statusErr: unknown = null;
            try {
                await DirectusService.uploadUserAvatar('user-44', Buffer.from('x'), 'a.jpg', 'image/jpeg');
            } catch (error) {
                statusErr = error;
            }
            expect(statusErr).toBeInstanceOf(Error);
            expect((statusErr as Error).message).toContain('403');

            globalThis.fetch = (async () =>
                new Response(JSON.stringify({ data: {} }), { status: 200 })) as unknown as typeof fetch;

            let missingIdErr: unknown = null;
            try {
                await DirectusService.uploadUserAvatar('user-44', Buffer.from('x'), 'a.jpg', 'image/jpeg');
            } catch (error) {
                missingIdErr = error;
            }
            expect(missingIdErr).toBeInstanceOf(Error);
            expect((missingIdErr as Error).message).toContain('file ID');
            expect(updateSpy).not.toHaveBeenCalled();
        } finally {
            globalThis.fetch = origFetch;
            if (origServiceUrl === undefined) {
                delete process.env.DIRECTUS_SERVICE_URL;
            } else {
                process.env.DIRECTUS_SERVICE_URL = origServiceUrl;
            }
            if (origUrl === undefined) {
                delete process.env.DIRECTUS_URL;
            } else {
                process.env.DIRECTUS_URL = origUrl;
            }
            if (origToken === undefined) {
                delete process.env.DIRECTUS_STATIC_TOKEN;
            } else {
                process.env.DIRECTUS_STATIC_TOKEN = origToken;
            }
        }
    });
});
