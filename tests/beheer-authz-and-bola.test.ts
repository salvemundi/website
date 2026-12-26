import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { COMMITTEES, type BeheerFeature } from '../apps/frontend/src/shared/lib/permissions-config';
import { checkFeatureAccess, type Committee } from '../apps/frontend/src/shared/lib/permissions';

const NOT_FOUND_SENTINEL = 'NEXT_NOT_FOUND';

interface MockUser {
    id: string;
    email: string;
    committees: Committee[];
}

let currentUser: MockUser | null = null;
let mockEventsById = new Map<number, { committee_id: number }>();
let mockSignupsById = new Map<
    number,
    { id: number; event_id: number; participant_name: string; payment_status: string }
>();

const mockDeleteEventSignupDb = mock(async (_signupId: number) => true);
const mockDbDeleteWhere = mock(async () => undefined);
const mockRevalidatePath = mock(() => {});
const mockRevalidateTag = mock(() => {});

mock.module('server-only', () => ({}));
mock.module('next/navigation', () => ({
    notFound: () => {
        throw new Error(NOT_FOUND_SENTINEL);
    },
}));
mock.module('next/cache', () => ({
    revalidatePath: mockRevalidatePath,
    revalidateTag: mockRevalidateTag,
}));
mock.module('@/server/auth/auth-utils', () => ({
    requireBeheerFeature: async (feature: BeheerFeature) => {
        if (!currentUser) {
            throw new Error('Helaas, je bent niet ingelogd en mag deze pagina niet bezoeken.');
        }
        const { hasAccess, isLeader } = checkFeatureAccess(currentUser.committees, feature);
        if (!hasAccess) {
            throw new Error('Helaas, je hebt geen rechten om deze pagina te bezoeken.');
        }
        return {
            user: currentUser,
            isLeader,
            canToggleVisibility: isLeader,
            impersonatedBy: null,
        };
    },
}));
mock.module('@/server/actions/action-wrapper', () => ({
    withBeheerAction:
        <TInput, TOutput>(config: {
            feature: BeheerFeature;
            requireLeader?: boolean;
            handler: (input: TInput, ctx: { user: MockUser; setAudit: () => void }) => Promise<TOutput>;
        }) =>
        async (input: TInput) => {
            if (!currentUser) return { success: false, error: 'Niet ingelogd' };
            const { hasAccess, isLeader } = checkFeatureAccess(currentUser.committees, config.feature);
            if (!hasAccess) return { success: false, error: 'Geen toegang' };
            if (config.requireLeader && !isLeader) return { success: false, error: 'Alleen leiders' };
            return config.handler(input, { user: currentUser, setAudit: () => {} });
        },
}));
mock.module('@/server/utils/logger', () => ({
    safeConsoleError: mock(() => {}),
    logInternalError: mock(() => {}),
    logWarn: mock(() => {}),
    logInfo: mock(() => {}),
}));
mock.module('@/server/utils/media', () => ({
    uploadToDirectus: mock(async () => ({ success: true, id: null })),
}));
mock.module('@/server/internal/activiteiten/activiteiten-db.utils', () => ({
    ACTIVE_SIGNUP_PENDING_WINDOW_MINUTES: 15,
    activeEventSignupWhere: mock(() => null),
    activeEventSignupCountSubquery: mock(() => null),
    countActiveEventSignupsDb: mock(async () => 0),
    deleteEventDb: mock(async () => true),
    deleteEventSignupDb: mockDeleteEventSignupDb,
    updateEventSignupDb: mock(async () => true),
    fetchEventSignupByIdDb: async (signupId: number) => mockSignupsById.get(signupId) ?? null,
    fetchEventSignupByTokenDb: async () => null,
}));
mock.module('@salvemundi/db', () => ({
    db: {
        select: () => ({
            from: () => ({
                where: (cond: unknown) => ({
                    limit: async () => {
                        const serialized = JSON.stringify(cond);
                        for (const [evId, row] of mockEventsById.entries()) {
                            if (serialized.includes(String(evId))) {
                                return [row];
                            }
                        }
                        return [];
                    },
                }),
            }),
        }),
        delete: () => ({
            where: mockDbDeleteWhere,
        }),
    },
    schema: {
        events: { id: 'events.id', committee_id: 'events.committee_id' },
        event_signups: { id: 'event_signups.id', event_id: 'event_signups.event_id' },
    },
}));

const { guardBeheerPage } = await import(
    '../apps/frontend/src/server/auth/beheer-page-guard'
);
const { hasActivityCommitteeAccess, isSignupScopedToEvent } = await import(
    '../apps/frontend/src/server/internal/activiteiten/activity-bola.utils'
);
const { deleteSignupAction } = await import(
    '../apps/frontend/src/server/actions/beheer/activiteiten/beheer-activiteiten-signups.actions'
);

const repoRoot = path.resolve(import.meta.dir, '..');

describe('H6: guardBeheerPage & /beheer page-level authorization', () => {
    beforeEach(() => {
        currentUser = null;
    });

    it('fails closed with notFound() when unauthenticated', async () => {
        await expect(guardBeheerPage('leden')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('activiteiten')).rejects.toThrow(NOT_FOUND_SENTINEL);
    });

    it('denies a committee member with only activiteiten access from leden, commissies, nda, and ICT pages', async () => {
        currentUser = {
            id: 'member-feest',
            email: 'feest@salvemundi.nl',
            committees: [{ id: 10, name: 'Feestcommissie', azure_group_id: COMMITTEES.FEEST, is_leader: false }],
        };

        const allowed = await guardBeheerPage('activiteiten');
        expect(allowed.user.id).toBe('member-feest');
        expect(allowed.isLeader).toBe(false);

        await expect(guardBeheerPage('activiteiten', { requireLeader: true })).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('leden')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('commissies')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('nda')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('coupons')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('impersonate')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('services')).rejects.toThrow(NOT_FOUND_SENTINEL);
    });

    it('allows BESTUUR on leden/commissies/nda while blocking ICT-only pages', async () => {
        currentUser = {
            id: 'board-1',
            email: 'bestuur@salvemundi.nl',
            committees: [{ id: 1, name: 'Bestuur', azure_group_id: COMMITTEES.BESTUUR, is_leader: true }],
        };

        const ledenAccess = await guardBeheerPage('leden');
        expect(ledenAccess.user.id).toBe('board-1');

        await expect(guardBeheerPage('impersonate')).rejects.toThrow(NOT_FOUND_SENTINEL);
        await expect(guardBeheerPage('sync')).rejects.toThrow(NOT_FOUND_SENTINEL);
    });

    it('verifies every /beheer/**/page.tsx enforces guardBeheerPage or an explicitly allowlisted server-side auth check', () => {
        const beheerAppRoot = path.join(repoRoot, 'apps/frontend/src/app/beheer');
        const discoveredPages: string[] = [];

        function walk(dir: string): void {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const fullPath = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    walk(fullPath);
                } else if (entry.isFile() && entry.name === 'page.tsx') {
                    discoveredPages.push(path.relative(repoRoot, fullPath).replaceAll('\\', '/'));
                }
            }
        }

        walk(beheerAppRoot);
        expect(discoveredPages.length).toBeGreaterThanOrEqual(30);

        const explicitAlternativeGuardPages = new Set([
            'apps/frontend/src/app/beheer/page.tsx',
            'apps/frontend/src/app/beheer/activiteiten/nieuw/page.tsx',
            'apps/frontend/src/app/beheer/activiteiten/[id]/aanwezigheid/page.tsx',
            'apps/frontend/src/app/beheer/activiteiten/[id]/bewerken/page.tsx',
            'apps/frontend/src/app/beheer/logging/page.tsx',
        ]);

        const missingGuard: string[] = [];
        for (const relPath of discoveredPages) {
            const source = readFileSync(path.join(repoRoot, relPath), 'utf8');
            if (explicitAlternativeGuardPages.has(relPath)) {
                const hasAltCheck =
                    source.includes('checkBeheerAccess(') ||
                    source.includes('getEnrichedSession(') ||
                    source.includes('requireBeheerFeature(');
                if (!hasAltCheck) {
                    missingGuard.push(`${relPath} (missing alternative auth check)`);
                }
            } else if (!source.includes('guardBeheerPage(')) {
                missingGuard.push(relPath);
            }
        }

        expect(missingGuard).toEqual([]);
    });
});

describe('H7: Cross-committee BOLA & leader enforcement on activities and signups', () => {
    const committeeAMember: Committee[] = [
        { id: 10, name: 'Feestcommissie', azure_group_id: COMMITTEES.FEEST, is_leader: false },
    ];
    const committeeALeader: Committee[] = [
        { id: 10, name: 'Feestcommissie', azure_group_id: COMMITTEES.FEEST, is_leader: true },
    ];
    const boardMember: Committee[] = [
        { id: 1, name: 'Bestuur', azure_group_id: COMMITTEES.BESTUUR, is_leader: true },
    ];

    beforeEach(() => {
        currentUser = null;
        mockEventsById = new Map([
            [100, { committee_id: 10 }], // Committee A's event
            [200, { committee_id: 20 }], // Committee B's event
        ]);
        mockSignupsById = new Map([
            [1001, { id: 1001, event_id: 100, participant_name: 'Alice', payment_status: 'paid' }],
            [2002, { id: 2002, event_id: 200, participant_name: 'Bob', payment_status: 'paid' }],
        ]);
        mockDeleteEventSignupDb.mockClear();
        mockDbDeleteWhere.mockClear();
    });

    it('enforces committee ownership and leader requirement for activity mutations', () => {
        // Non-leader member: allowed for signup management on own committee, blocked for activity edit/delete
        expect(hasActivityCommitteeAccess(committeeAMember, 10)).toBe(true);
        expect(hasActivityCommitteeAccess(committeeAMember, 20)).toBe(false);
        expect(hasActivityCommitteeAccess(committeeAMember, 10, { requireLeader: true })).toBe(false);

        // Committee A leader: allowed for own committee, blocked for Committee B
        expect(hasActivityCommitteeAccess(committeeALeader, 10, { requireLeader: true })).toBe(true);
        expect(hasActivityCommitteeAccess(committeeALeader, 20, { requireLeader: true })).toBe(false);

        // Board/ICT: allowed across all committees
        expect(hasActivityCommitteeAccess(boardMember, 20, { requireLeader: true })).toBe(true);
    });

    it('isSignupScopedToEvent rejects cross-event or missing signups', () => {
        expect(isSignupScopedToEvent({ event_id: 100 }, 100)).toBe(true);
        expect(isSignupScopedToEvent({ event_id: 200 }, 100)).toBe(false);
        expect(isSignupScopedToEvent(null, 100)).toBe(false);
    });

    it('blocks Committee A member from deleting Committee B signup using Committee A eventId', async () => {
        currentUser = {
            id: 'user-comm-a',
            email: 'a@salvemundi.nl',
            committees: committeeAMember,
        };

        // Pass Committee A's eventId (100) with Committee B's signupId (2002)
        const result = await deleteSignupAction(2002, 100);

        expect(result.success).toBe(false);
        expect(result.error).toBe('Aanmelding hoort niet bij deze activiteit.');
        expect(mockDeleteEventSignupDb).not.toHaveBeenCalled();
        expect(mockDbDeleteWhere).not.toHaveBeenCalled();
    });

    it('allows Committee A member to delete a signup belonging to their own Committee A event', async () => {
        currentUser = {
            id: 'user-comm-a',
            email: 'a@salvemundi.nl',
            committees: committeeAMember,
        };

        const result = await deleteSignupAction(1001, 100);

        expect(result.success).toBe(true);
        expect(mockDeleteEventSignupDb).toHaveBeenCalledWith(1001);
        expect(mockDbDeleteWhere).toHaveBeenCalledTimes(1);
    });
});
