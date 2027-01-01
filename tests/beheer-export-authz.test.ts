import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { COMMITTEES, type BeheerFeature } from '@salvemundi/validations/permissions';
import { canExportFeature, checkFeatureAccess, type Committee } from '../apps/frontend/src/shared/lib/permissions';
import { sanitizeCsvCell, serializeCsvObjects, serializeCsvRows } from '../apps/frontend/src/shared/lib/utils/csv';

interface MockUser {
    id: string;
    email: string;
    committees: Committee[];
}

let currentUser: MockUser | null = null;
const auditCalls: Array<{ action: string; resource?: unknown; metadata?: unknown }> = [];

const mockActivitiesById = new Map<number, { id: number; name: string; committee_id: number | null }>([
    [101, { id: 101, name: 'Kamp Weekend', committee_id: 20 }],
    [102, { id: 102, name: 'Feest Borrel', committee_id: 10 }],
    [103, { id: 103, name: 'Zonder Commissie', committee_id: null }],
]);

const mockActivitySignups = [
    {
        id: 1,
        participant_name: '=CMD|\' /C calc\'!A0',
        participant_email: 'alice@example.com',
        participant_phone: '+31612345678',
        payment_status: 'paid',
        amount_paid: 15,
        created_at: '2026-05-01T12:00:00.000Z',
        checked_in: true,
        checked_in_at: null,
        is_member: true,
        directus_relations: null,
    },
];

const mockTrip = {
    id: 7,
    name: 'SkiReis 2026',
    is_bus_trip: true,
};

const mockTripSignups = [
    {
        id: 501,
        trip_id: 7,
        first_name: 'Jan',
        last_name: 'Jansen',
        email: 'jan@salvemundi.nl',
        phone_number: '0612345678',
        date_of_birth: '2002-04-10',
        id_document: 'passport' as const,
        document_number: 'NL123456789',
        allergies: 'Pinda',
        special_notes: 'Geen',
        willing_to_drive: true,
        role: 'participant' as const,
        status: 'confirmed' as const,
        deposit_paid: true,
        full_payment_paid: true,
        deposit_paid_at: '2026-01-10T10:00:00.000Z',
        full_payment_paid_at: '2026-02-10T10:00:00.000Z',
        created_at: '2026-01-01T10:00:00.000Z',
        room_id: 1,
        bus_id: 2,
    },
];

const mockTripGroups = [
    { id: 1, trip_id: 7, type: 'room' as const, name: 'Kamer 1', capacity: 4, display_order: 1, is_locked: false, notes: null },
    { id: 2, trip_id: 7, type: 'bus' as const, name: 'Bus A', capacity: 50, display_order: 1, is_locked: false, notes: null },
];

mock.module('server-only', () => ({}));
mock.module('next/server', () => ({
    NextResponse: Object.assign(
        class MockNextResponse extends Response {
            static json(body: unknown, init?: ResponseInit) {
                return new Response(JSON.stringify(body), {
                    ...init,
                    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
                });
            }
        },
        {}
    ),
}));
mock.module('next/cache', () => ({
    revalidatePath: mock(() => {}),
    revalidateTag: mock(() => {}),
    unstable_noStore: mock(() => {}),
}));
mock.module('@/shared/lib/logger', () => ({
    safeConsoleError: mock(() => {}),
    logInternalError: mock(() => {}),
    logWarn: mock(() => {}),
    logInfo: mock(() => {}),
}));
mock.module('@/server/auth/auth-utils', () => ({
    getEnrichedSession: async () => (currentUser ? { user: currentUser } : null),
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
            canExport: canExportFeature(currentUser.committees, feature),
            impersonatedBy: null,
        };
    },
}));
mock.module('@/server/actions/action-wrapper', () => ({
    withBeheerAction:
        <TInput, TOutput>(config: {
            feature: BeheerFeature;
            requireLeader?: boolean;
            leaderErrorMessage?: string;
            schema?: { safeParse: (v: unknown) => { success: boolean; data?: unknown } };
            audit?: { action: string } | false;
            handler: (
                input: TInput,
                ctx: {
                    user: MockUser;
                    userId: string;
                    isLeader: boolean;
                    canToggleVisibility: boolean;
                    canExport: boolean;
                    setAudit: (data: { resource?: unknown; metadata?: unknown }) => void;
                }
            ) => Promise<TOutput>;
        }) =>
        async (rawInput: TInput) => {
            if (!currentUser) return { success: false, error: 'Niet ingelogd' };
            const { hasAccess, isLeader } = checkFeatureAccess(currentUser.committees, config.feature);
            if (!hasAccess) return { success: false, error: 'Geen toegang' };
            if (config.requireLeader && !isLeader) {
                return { success: false, error: config.leaderErrorMessage ?? 'Alleen leiders' };
            }
            const parsed = config.schema ? config.schema.safeParse(rawInput) : { success: true, data: rawInput };
            if (!parsed.success) return { success: false, error: 'Ongeldige invoer' };

            const auditData: { resource?: unknown; metadata?: unknown } = {};
            const res = await config.handler(parsed.data as TInput, {
                user: currentUser,
                userId: currentUser.id,
                isLeader,
                canToggleVisibility: isLeader,
                canExport: canExportFeature(currentUser.committees, config.feature),
                setAudit: (d) => Object.assign(auditData, d),
            });
            if (config.audit && res && typeof res === 'object' && 'success' in res && (res as { success?: boolean }).success) {
                auditCalls.push({ action: config.audit.action, ...auditData });
            }
            return res;
        },
}));
mock.module('@/server/queries/activiteiten/beheer-activiteiten.queries', () => ({
    getActivityByIdInternal: async (id: string) => mockActivitiesById.get(Number(id)) ?? null,
    getActivitySignupsInternal: async () => mockActivitySignups,
}));
mock.module('@/server/internal/activiteiten/activiteiten-db.utils', () => ({
    deleteEventDb: mock(async () => true),
    deleteEventSignupDb: mock(async () => true),
    updateEventSignupDb: mock(async () => true),
    fetchEventSignupByIdDb: async () => null,
    fetchEventSignupByTokenDb: async () => null,
}));
const mockUpdateTripSignupDb = mock(async (_id: number, _payload: Record<string, unknown>) => true);
mock.module('@/server/internal/reis/reis-signup-db.utils', () => ({
    fetchAllTripSignupsDb: async () => mockTripSignups,
    fetchTripSignupByIdDb: async (id: number) => mockTripSignups.find((s) => s.id === id) ?? null,
    fetchTripSignupActivitiesDb: async () => [],
    updateTripSignupDb: mockUpdateTripSignupDb,
    deleteTripSignupDb: mock(async () => true),
    fetchSelectedSignupActivitiesDb: async () => [],
}));
mock.module('@/server/internal/reis/reis-trip-db.utils', () => ({
    fetchTripByIdDb: async (id: number) => (id === mockTrip.id ? mockTrip : null),
}));
mock.module('@/server/internal/reis/reis-group-db.utils', () => ({
    fetchTripGroupsDb: async () => mockTripGroups,
}));
mock.module('@/server/internal/kroegentocht/kroegentocht-signup-db.utils', () => ({
    fetchPubCrawlSignupsDb: async () => [],
    fetchPubCrawlSignupByIdDb: async () => null,
    updatePubCrawlSignupDb: mock(async () => true),
    deletePubCrawlSignupDb: mock(async () => true),
}));
mock.module('@/server/internal/kroegentocht/kroegentocht-google-sheet.utils', () => ({
    scheduleKroegSheetSync: mock(() => {}),
    syncKroegSheetNow: mock(async () => ({ synced: true })),
    getKroegSheetUrl: mock(async () => 'https://docs.google.com/spreadsheets/d/test/edit'),
    getKroegGroupRowsForCsv: mock(async () => [
        ['Kroegentocht - geëxporteerd op nu'],
        ['1 - Groep A'],
        ['=CMD|calc'],
    ]),
}));
mock.module('@/server/internal/kroegentocht/kroegentocht-ticket-access.utils', () => ({
    TICKET_COOKIE_NAME: 'kroeg_tickets',
    decodeTicketCookie: () => [],
    fetchSignupTicketInfo: async (signupId: number) => ({
        signupId,
        eventId: 5,
        eventName: 'Kroegentocht 2026',
        eventDate: '2026-06-01',
        whatsappUrl: null,
        tickets: [{ id: 1, name: 'Alice', initial: 'A', qrToken: 'tok-1', checkedIn: false }],
    }),
}));
mock.module('@/server/internal/kroegentocht/kroegentocht-ticket-pdf.utils', () => ({
    buildTicketsPdf: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46]),
}));
mock.module('@salvemundi/db', () => ({
    db: {
        select: () => ({
            from: (table: unknown) => ({
                where: (cond: unknown) => ({
                    limit: async () => {
                        const serialized = JSON.stringify(cond);
                        if (table === 'events') {
                            for (const [evId, row] of mockActivitiesById.entries()) {
                                if (serialized.includes(String(evId))) {
                                    return [{ committee_id: row.committee_id }];
                                }
                            }
                            return [];
                        }
                        if (table === 'pub_crawl_events') {
                            return [{ name: 'Kroegentocht 2026' }];
                        }
                        if (table === 'pub_crawl_signups') {
                            return [{ userId: 'other-user' }];
                        }
                        return [];
                    },
                }),
            }),
        }),
    },
    schema: {
        events: 'events',
        pub_crawl_events: 'pub_crawl_events',
        pub_crawl_signups: 'pub_crawl_signups',
    },
}));

const { hasActivityCommitteeAccess } = await import(
    '../apps/frontend/src/server/internal/activiteiten/activity-bola.utils'
);
const { sanitizeTripSignupForAccess } = await import(
    '../apps/frontend/src/server/internal/reis/reis-export.utils'
);
const { exportActivitySignupsCsvAction } = await import(
    '../apps/frontend/src/server/actions/beheer/activiteiten/beheer-activiteiten-signups.actions'
);
const {
    getTripSignups,
    getTripSignup,
    updateTripSignup,
    exportTripSignupsCsvAction,
    exportTripGroupingCsvAction,
} = await import('../apps/frontend/src/server/actions/beheer/reis/beheer-reis-signups.actions');
const {
    exportPubCrawlGroupsCsvAction,
    syncPubCrawlGoogleSheet,
} = await import('../apps/frontend/src/server/actions/beheer/kroegentocht/beheer-kroegentocht-signup.actions');
const { GET: getKroegTicketsPdf } = await import(
    '../apps/frontend/src/app/api/kroegentocht/tickets/[signupId]/route'
);

const repoRoot = path.resolve(import.meta.dir, '..');

const ICT_COMMITTEES: Committee[] = [{ id: 1, name: 'ICT', azure_group_id: COMMITTEES.ICT, is_leader: false }];
const BESTUUR_COMMITTEES: Committee[] = [{ id: 2, name: 'Bestuur', azure_group_id: COMMITTEES.BESTUUR, is_leader: false }];
const KANDI_COMMITTEES: Committee[] = [{ id: 3, name: 'Kandi', azure_group_id: COMMITTEES.KANDI, is_leader: false }];
const FEEST_MEMBER: Committee[] = [{ id: 10, name: 'Feest', azure_group_id: COMMITTEES.FEEST, is_leader: false }];
const FEEST_LEADER: Committee[] = [{ id: 10, name: 'Feest', azure_group_id: COMMITTEES.FEEST, is_leader: true }];
const KAMP_LEADER: Committee[] = [{ id: 20, name: 'Kamp', azure_group_id: COMMITTEES.KAMP, is_leader: true }];
const REIS_MEMBER: Committee[] = [{ id: 30, name: 'Reis', azure_group_id: COMMITTEES.REIS, is_leader: false }];
const REIS_LEADER: Committee[] = [{ id: 30, name: 'Reis', azure_group_id: COMMITTEES.REIS, is_leader: true }];

describe('canExportFeature central policy', () => {
    it('allows BESTUUR, KANDI, ICT, and own committee leaders', () => {
        expect(canExportFeature(ICT_COMMITTEES, 'reis')).toBe(true);
        expect(canExportFeature(BESTUUR_COMMITTEES, 'reis')).toBe(true);
        expect(canExportFeature(KANDI_COMMITTEES, 'reis')).toBe(true);
        expect(canExportFeature(REIS_LEADER, 'reis')).toBe(true);
        expect(canExportFeature(KAMP_LEADER, 'activiteiten', { resourceCommitteeId: 20 })).toBe(true);
        expect(canExportFeature(BESTUUR_COMMITTEES, 'activiteiten', { resourceCommitteeId: 20 })).toBe(true);
        expect(canExportFeature(KANDI_COMMITTEES, 'activiteiten', { resourceCommitteeId: 20 })).toBe(true);
        expect(canExportFeature(ICT_COMMITTEES, 'activiteiten', { resourceCommitteeId: null })).toBe(true);
    });

    it('denies regular committee members, cross-committee leaders, and missing resourceCommitteeId', () => {
        expect(canExportFeature(REIS_MEMBER, 'reis')).toBe(false);
        expect(canExportFeature(FEEST_MEMBER, 'kroegentocht')).toBe(false);
        expect(canExportFeature(FEEST_MEMBER, 'activiteiten', { resourceCommitteeId: 10 })).toBe(false);
        expect(canExportFeature(FEEST_LEADER, 'reis')).toBe(false);
        expect(canExportFeature(FEEST_LEADER, 'activiteiten', { resourceCommitteeId: 20 })).toBe(false);
        expect(canExportFeature(KAMP_LEADER, 'activiteiten', { resourceCommitteeId: null })).toBe(false);
        expect(canExportFeature(KAMP_LEADER, 'activiteiten', { resourceCommitteeId: 0 })).toBe(false);
        expect(canExportFeature([], 'leden')).toBe(false);
    });
});

describe('Central CSV builder formula-injection protection', () => {
    it('neutralizes Excel formula-injection payloads including leading whitespace and tabs', () => {
        expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
        expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
        expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
        expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
        expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
        expect(sanitizeCsvCell('  =HYPERLINK("https://evil.example")')).toBe('\'  =HYPERLINK("https://evil.example")');
    });

    it('keeps safe negative numbers and regular strings intact while applying RFC-4180 escaping', () => {
        expect(sanitizeCsvCell('-12.50')).toBe('-12.50');
        expect(sanitizeCsvCell('Jan Jansen')).toBe('Jan Jansen');

        const csv = serializeCsvObjects(
            [{ Naam: '=1+1', Opmerking: 'Hallo, "wereld"' }],
            { headers: ['Naam', 'Opmerking'] }
        );
        expect(csv).toBe('Naam,Opmerking\r\n\'=1+1,"Hallo, ""wereld"""');

        const semiCsv = serializeCsvRows([['Groep;1', '@SUM(A1)']], { delimiter: ';' });
        expect(semiCsv).toBe('"Groep;1";\'@SUM(A1)');
    });
});

describe('Activiteiten BOLA & server-side export', () => {
    beforeEach(() => {
        currentUser = null;
        auditCalls.length = 0;
    });

    it('verifies aanmeldingen/page.tsx enforces guardBeheerPage, BOLA, and canExportFeature', () => {
        const source = readFileSync(
            path.join(repoRoot, 'apps/frontend/src/app/beheer/activiteiten/[id]/aanmeldingen/page.tsx'),
            'utf8'
        );
        expect(source).toContain("guardBeheerPage('activiteiten')");
        expect(source).toContain('hasActivityCommitteeAccess(');
        expect(source).toContain("canExportFeature(userCommittees, 'activiteiten'");
        expect(source).toContain('<BeheerUnauthorized');
    });

    it('only links to signups the viewer may open', () => {
        const read = (file: string) => readFileSync(path.join(repoRoot, 'apps/frontend/src', file), 'utf8');
        expect(read('app/beheer/activiteiten/page.tsx')).toContain('manageableEventIds={manageableEventIds}');
        expect(read('components/islands/beheer/activities/ActivityCard.tsx')).toContain('{canManage ? (');
        expect(read('components/ui/beheer/dashboard/DashboardSections.tsx')).toContain('href={ev.canViewSignups ?');
    });

    it('blocks FEEST member and FEEST leader from viewing or exporting KAMP activity', async () => {
        expect(hasActivityCommitteeAccess(FEEST_MEMBER, 20)).toBe(false);
        expect(hasActivityCommitteeAccess(FEEST_LEADER, 20)).toBe(false);

        currentUser = { id: 'feest-member', email: 'm@salvemundi.nl', committees: FEEST_MEMBER };
        const memberRes = await exportActivitySignupsCsvAction({ eventId: 101 });
        expect(memberRes.success).toBe(false);

        currentUser = { id: 'feest-leader', email: 'l@salvemundi.nl', committees: FEEST_LEADER };
        const leaderRes = await exportActivitySignupsCsvAction({ eventId: 101 });
        expect(leaderRes.success).toBe(false);
        expect(auditCalls).toHaveLength(0);
    });

    it('allows KAMP leader to export own KAMP activity with sanitized CSV and audit log', async () => {
        currentUser = { id: 'kamp-leader', email: 'kamp@salvemundi.nl', committees: KAMP_LEADER };
        const res = await exportActivitySignupsCsvAction({ eventId: 101 });
        expect(res.success).toBe(true);
        if (res.success) {
            expect(res.rowCount).toBe(1);
            expect(res.csv).toContain("'=CMD|' /C calc'!A0");
            expect(res.csv).toContain("'+31612345678");
        }
        expect(auditCalls).toHaveLength(1);
        expect(auditCalls[0]?.action).toBe('activiteiten.export.downloaded');
    });
});

describe('Reis data minimization & server-side exports', () => {
    beforeEach(() => {
        currentUser = null;
        auditCalls.length = 0;
    });

    it('strips document_number for regular REIS members and blocks CSV exports', async () => {
        currentUser = { id: 'reis-member', email: 'rm@salvemundi.nl', committees: REIS_MEMBER };

        const signups = await getTripSignups(7);
        expect(signups).toHaveLength(1);
        expect(signups[0]?.document_number).toBeNull();
        expect('access_token' in (signups[0] ?? {})).toBe(false);

        const single = await getTripSignup(501);
        expect(single?.document_number).toBeNull();
        expect('access_token' in (single ?? {})).toBe(false);

        const signupsExport = await exportTripSignupsCsvAction({ tripId: 7 });
        expect(signupsExport.success).toBe(false);

        const groupingExport = await exportTripGroupingCsvAction(7);
        expect(groupingExport.success).toBe(false);
        expect(auditCalls).toHaveLength(0);
    });

    it('preserves document_number and allows exports for REIS leader, BESTUUR, KANDI, and ICT', async () => {
        for (const [label, committees] of [
            ['REIS leader', REIS_LEADER],
            ['BESTUUR', BESTUUR_COMMITTEES],
            ['KANDI', KANDI_COMMITTEES],
            ['ICT', ICT_COMMITTEES],
        ] as const) {
            currentUser = { id: label, email: `${label}@salvemundi.nl`, committees: [...committees] };

            const signups = await getTripSignups(7);
            expect(signups[0]?.document_number).toBe('NL123456789');
            expect('access_token' in (signups[0] ?? {})).toBe(false);

            const single = await getTripSignup(501);
            expect(single?.document_number).toBe('NL123456789');
            expect('access_token' in (single ?? {})).toBe(false);

            const res = await exportTripSignupsCsvAction({ tripId: 7 });
            expect(res.success).toBe(true);
            if (res.success) {
                expect(res.csv).toContain('NL123456789');
            }

            const groupRes = await exportTripGroupingCsvAction(7);
            expect(groupRes.success).toBe(true);
        }

        const nonLeaderSanitized = sanitizeTripSignupForAccess(mockTripSignups[0]!, false);
        const leaderSanitized = sanitizeTripSignupForAccess(mockTripSignups[0]!, true);
        expect(nonLeaderSanitized.document_number).toBeNull();
        expect('access_token' in nonLeaderSanitized).toBe(false);
        expect(leaderSanitized.document_number).toBe('NL123456789');
        expect('access_token' in leaderSanitized).toBe(false);
    });

    it('never overwrites document_number when a regular REIS member submits an update', async () => {
        mockUpdateTripSignupDb.mockClear();
        currentUser = { id: 'reis-member', email: 'rm@salvemundi.nl', committees: REIS_MEMBER };

        const formData = new FormData();
        formData.set('id', '501');
        formData.set('first_name', 'Jan');
        formData.set('last_name', 'Jansen');
        formData.set('email', 'jan@salvemundi.nl');
        formData.set('phone_number', '0612345678');
        formData.set('date_of_birth', '2002-04-10');
        formData.set('status', 'confirmed');
        formData.set('role', 'participant');
        formData.set('allergies', 'Pinda');
        formData.set('special_notes', 'Aangepaste notitie');
        // Even if a crafted client payload includes an empty or forged document_number, server strips it.
        formData.set('document_number', '');

        const res = await updateTripSignup(null, formData);
        expect(res.success).toBe(true);
        expect(mockUpdateTripSignupDb).toHaveBeenCalledTimes(1);
        const [, payload] = mockUpdateTripSignupDb.mock.calls[0]!;
        expect('document_number' in payload).toBe(false);
        expect(payload.special_notes).toBe('Aangepaste notitie');
    });
});

describe('Kroegentocht bulk export vs single ticket PDF', () => {
    beforeEach(() => {
        currentUser = null;
        auditCalls.length = 0;
    });

    it('blocks regular FEEST member from bulk CSV and Google Sheet sync', async () => {
        currentUser = { id: 'feest-member', email: 'fm@salvemundi.nl', committees: FEEST_MEMBER };

        const csvRes = await exportPubCrawlGroupsCsvAction(5);
        expect(csvRes.success).toBe(false);

        const sheetRes = await syncPubCrawlGoogleSheet(5);
        expect(sheetRes.success).toBe(false);
        expect(auditCalls).toHaveLength(0);
    });

    it('allows FEEST leader to export bulk CSV (with formula protection) and sync Google Sheet', async () => {
        currentUser = { id: 'feest-leader', email: 'fl@salvemundi.nl', committees: FEEST_LEADER };

        const csvRes = await exportPubCrawlGroupsCsvAction(5);
        expect(csvRes.success).toBe(true);
        if (csvRes.success) {
            expect(csvRes.csv).toContain("'=CMD|calc");
        }

        const sheetRes = await syncPubCrawlGoogleSheet(5);
        expect(sheetRes.success).toBe(true);
        expect(auditCalls.map((c) => c.action)).toEqual([
            'kroegentocht.export.downloaded',
            'kroegentocht.sheet.synced',
        ]);
    });

    it('still allows regular FEEST member to download a single ticket PDF for door assistance', async () => {
        currentUser = { id: 'feest-member', email: 'fm@salvemundi.nl', committees: FEEST_MEMBER };

        const req = Object.assign(new Request('https://salvemundi.nl/api/kroegentocht/tickets/42'), {
            cookies: { get: () => undefined },
        }) as never;
        const res = await getKroegTicketsPdf(req, { params: Promise.resolve({ signupId: '42' }) });

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('application/pdf');
    });
});
