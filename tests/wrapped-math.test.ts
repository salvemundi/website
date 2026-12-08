import { describe, expect, it } from 'bun:test';
import {
    collectWrappedAttendanceDates,
    computeLongestSignupRun,
    computeMembershipDays,
    computeTopPercent,
    computeWrappedScore,
    detectBulkMigratedEventIds,
    formatEarlyBirdDuration,
    getAlternateSalveMundiEmail,
    getDefaultWrappedYear,
    getYearWindow,
    hasValidLinkedSpendEntity,
    isAllowedTransactionEnvironment,
    isSignupTimeReliable,
    isWrappedCommittee,
    mergeActivityAttendance
} from '../apps/frontend/src/server/queries/wrapped/samu-wrapped.math';
import { COMMITTEES } from '../apps/frontend/src/shared/lib/permissions-config';
import { haversineKm } from '../apps/frontend/src/shared/lib/utils/geolocation';

describe('Samu Wrapped math helpers', () => {
    describe('computeTopPercent', () => {
        it('uses standard competition rank (COUNT(score > me) + 1) and never punishes ties', () => {
            // 10 leden met score 5, 45 met score 2, 45 met score 1 -> totaal 100
            const scores = [
                ...Array.from({ length: 10 }, () => 5),
                ...Array.from({ length: 45 }, () => 2),
                ...Array.from({ length: 45 }, () => 1)
            ];
            expect(computeTopPercent(5, scores)).toBe(1); // rank 1 / 100 -> 1%
            expect(computeTopPercent(2, scores)).toBe(11); // rank 11 / 100 -> 11% (niet 55%!)
            expect(computeTopPercent(1, scores)).toBe(56); // rank 56 / 100 -> 56% (ook > 50% teruggegeven!)
        });

        it('returns valid percentage for #1, last place, and low-activity members (> 50%)', () => {
            const scores = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
            expect(computeTopPercent(20, scores)).toBe(5); // 1/20 = 5%
            expect(computeTopPercent(5, scores)).toBe(80); // 16/20 = 80%
            expect(computeTopPercent(1, scores)).toBe(100); // 20/20 = 100%
        });

        it('ignores 0-score entries and returns null for score <= 0 or < minParticipants', () => {
            const scores = [0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
            expect(computeTopPercent(0, scores)).toBeNull();
            expect(computeTopPercent(-2, scores)).toBeNull();
            expect(computeTopPercent(10, [1, 2, 3, 4, 5])).toBeNull();
            expect(computeTopPercent(10, scores)).toBe(10); // 10 positieve deelnemers -> 1/10 = 10%
        });
    });

    describe('computeWrappedScore', () => {
        it('caps stickers and merch at 5 points each and includes borrelbar + intro', () => {
            const base = computeWrappedScore({
                activities: 2,
                pubCrawls: 1,
                trips: 1,
                stickers: 50, // zou 25 pt zijn, afgetopt op 5
                merchItems: 20, // zou 10 pt zijn, afgetopt op 5
                committees: 1,
                committeeLeaders: 1,
                borrelbarClaimed: true,
                introParticipated: true,
                introLeader: false
            });
            // 2*1 + 1*1 + 1*3 + 5 + 5 + 1*2 + 1*1 + 1 + 2 = 22
            expect(base).toBe(22);

            const leader = computeWrappedScore({
                activities: 0,
                pubCrawls: 0,
                trips: 0,
                stickers: 0,
                merchItems: 0,
                committees: 0,
                committeeLeaders: 0,
                borrelbarClaimed: false,
                introParticipated: true,
                introLeader: true
            });
            // introLeader (3) vervangt introParticipant (2), telt niet dubbel op
            expect(leader).toBe(3);
        });
    });

    describe('detectBulkMigratedEventIds', () => {
        it('flags events with >= 3 signups within 10 seconds of publish_date', () => {
            const migrated = detectBulkMigratedEventIds([
                { eventId: 10, secondsAfterPublish: 0 },
                { eventId: 10, secondsAfterPublish: 2 },
                { eventId: 10, secondsAfterPublish: 9.5 },
                { eventId: 11, secondsAfterPublish: 3 },
                { eventId: 11, secondsAfterPublish: 4 },
                { eventId: 11, secondsAfterPublish: 45 },
                { eventId: 12, secondsAfterPublish: -5 },
                { eventId: 12, secondsAfterPublish: null }
            ]);
            expect(migrated.has(10)).toBe(true);
            expect(migrated.has(11)).toBe(false);
            expect(migrated.has(12)).toBe(false);
        });
    });

    describe('computeMembershipDays', () => {
        it('does not swallow multi-year gaps when originele_betaaldatum is years before expiry', () => {
            const res = computeMembershipDays(
                {
                    payments: [],
                    history: [],
                    lastPayment: '2022-09-01',
                    expiry: '2027-08-31'
                },
                new Date('2026-12-08T12:00:00Z'),
                2026
            );
            expect(res.memberSince).toBe('2022-09-01');
            expect(res.hadBreak).toBe(true);
            // 2022-09-01..2023-09-01 (365d) + 2026-09-01..2026-12-09 (99d) = 464d (niet 1560d!)
            expect(res.daysMember).toBe(464);
        });

        it('clips historical years to end of maxYear', () => {
            const res = computeMembershipDays(
                {
                    payments: ['2024-09-01'],
                    history: [],
                    lastPayment: null,
                    expiry: null
                },
                new Date('2026-12-08T12:00:00Z'),
                2024
            );
            // 2024-09-01 t/m 2024-12-31 = 122 dagen
            expect(res.daysMember).toBe(122);
            expect(res.hadBreak).toBe(false);
            expect(res.olderThanLogging).toBe(false);
        });

        it('flags olderThanLogging for early 2021 transactions, legacy profile start, or earlier board history', () => {
            // 1. Eerste digitale betalingsgolf (<= 2021-06-30) -> true
            const earlyTx = computeMembershipDays(
                { payments: ['2021-04-12', '2025-09-01'], history: [], lastPayment: null, expiry: '2026-08-31' },
                new Date('2026-12-08T12:00:00Z'),
                2026
            );
            expect(earlyTx.olderThanLogging).toBe(true);

            // 2. Geen transacties, maar legacy originele_betaaldatum <= 2023-08-31 -> true
            const legacyProfile = computeMembershipDays(
                { payments: [], history: [], lastPayment: '2023-08-23', expiry: '2027-08-31' },
                new Date('2026-12-08T12:00:00Z'),
                2026
            );
            expect(legacyProfile.olderThanLogging).toBe(true);

            // 3. Bestuursjaar eerder dan vroegst gelogde lidmaatschap -> true
            const olderBoard = computeMembershipDays(
                { payments: ['2024-09-01'], history: [], lastPayment: null, expiry: '2026-08-31', earliestBoardYear: 2020 },
                new Date('2026-12-08T12:00:00Z'),
                2026
            );
            expect(olderBoard.olderThanLogging).toBe(true);

            // 4. Regulier nieuwer lid zonder oudere bestuurshistorie -> false
            const regular = computeMembershipDays(
                { payments: ['2024-09-01', '2025-09-01'], history: [], lastPayment: '2025-09-01', expiry: '2026-08-31', earliestBoardYear: 2025 },
                new Date('2026-12-08T12:00:00Z'),
                2026
            );
            expect(regular.olderThanLogging).toBe(false);
        });
    });

    describe('computeLongestSignupRun', () => {
        it('finds the longest consecutive run of >= 3 events', () => {
            const events = [
                { id: 1, name: 'A' },
                { id: 2, name: 'B' },
                { id: 3, name: 'C' },
                { id: 4, name: 'D' },
                { id: 5, name: 'E' }
            ];
            expect(computeLongestSignupRun(new Set([1, 2, 4, 5]), events)).toEqual({ count: 2, events: ['A', 'B'] });
            expect(computeLongestSignupRun(new Set([2, 3, 4]), events)).toEqual({ count: 3, events: ['B', 'C', 'D'] });
            expect(computeLongestSignupRun(new Set([1, 2]), events)).toEqual({ count: 0, events: [] });
        });
    });

    describe('getDefaultWrappedYear, getYearWindow & formatEarlyBirdDuration', () => {
        it('picks previous year in January/February and caps current year at today', () => {
            expect(getDefaultWrappedYear(new Date('2026-01-15T12:00:00Z'))).toBe(2025);
            expect(getDefaultWrappedYear(new Date('2026-02-28T12:00:00Z'))).toBe(2025);
            expect(getDefaultWrappedYear(new Date('2026-03-01T12:00:00Z'))).toBe(2026);

            const cur = getYearWindow(2026, new Date('2026-12-08T12:00:00Z'));
            expect(cur.effectiveEndDate).toBe('2026-12-08');
            expect(cur.effectiveEndExclusive).toBe('2026-12-09');
            expect(cur.isCurrentYear).toBe(true);

            const past = getYearWindow(2025, new Date('2026-12-08T12:00:00Z'));
            expect(past.effectiveEndDate).toBe('2025-12-31');
            expect(past.effectiveEndExclusive).toBe('2026-01-01');
            expect(past.isCurrentYear).toBe(false);
        });

        it('formats singular minute and 60 minutes as 1 uur', () => {
            expect(formatEarlyBirdDuration(0.01)).toBe('1 minuut');
            expect(formatEarlyBirdDuration(0.5)).toBe('30 minuten');
            expect(formatEarlyBirdDuration(0.995)).toBe('1 uur');
            expect(formatEarlyBirdDuration(2.4)).toBe('2 uur');
        });
    });

    describe('haversineKm', () => {
        it('computes accurate great-circle distance', () => {
            expect(haversineKm(51.4511, 5.48, 51.4511, 5.48)).toBe(0);
            const ehvToAms = haversineKm(51.4511, 5.48, 52.3676, 4.9041);
            expect(ehvToAms).toBeGreaterThan(105);
            expect(ehvToAms).toBeLessThan(115);
        });
    });

    describe('mergeActivityAttendance (approved photographer deduplication)', () => {
        it('deduplicates photographer + signup on same eventId, counts photographer-only once without speed stats, and ignores non-approved/other users', () => {
            const userId = 'user-1';
            const { events, photographerCount } = mergeActivityAttendance(
                userId,
                [
                    {
                        eventId: 101,
                        name: 'Borrel',
                        date: '2026-03-10',
                        signupHour: 14,
                        minutesAfterPublish: 3,
                        minutesBeforeDeadline: 120,
                        checkedIn: true,
                        committee: 'Feestcommissie'
                    }
                ],
                [
                    // Zelfde event als signup -> geen dubbeltelling (blijft 1)
                    {
                        eventId: 101,
                        name: 'Borrel',
                        date: '2026-03-10',
                        committee: 'Feestcommissie',
                        status: 'approved',
                        assignedPhotographerUserId: userId
                    },
                    // Alleen als fotograaf aanwezig -> telt als 1, maar zonder aanmeldsnelheid/uur
                    {
                        eventId: 102,
                        name: 'Gala',
                        date: '2026-05-20',
                        committee: 'Galacommissie',
                        status: 'approved',
                        assignedPhotographerUserId: userId
                    },
                    // Niet approved -> telt als 0
                    {
                        eventId: 103,
                        name: 'Requested Event',
                        date: '2026-06-01',
                        committee: null,
                        status: 'requested',
                        assignedPhotographerUserId: userId
                    },
                    // Andere fotograaf toegewezen (bijv. user was aanvrager of proposed) -> telt als 0
                    {
                        eventId: 104,
                        name: 'Other Photographer Event',
                        date: '2026-06-15',
                        committee: null,
                        status: 'approved',
                        assignedPhotographerUserId: 'user-2'
                    },
                    // Geen event_id -> telt als 0
                    {
                        eventId: null,
                        name: 'Losse fotoshoot',
                        date: '2026-07-01',
                        committee: null,
                        status: 'approved',
                        assignedPhotographerUserId: userId
                    }
                ]
            );

            expect(events.map((e) => e.eventId)).toEqual([101, 102]);
            expect(photographerCount).toBe(2);

            const signupAndPhoto = events.find((e) => e.eventId === 101);
            expect(signupAndPhoto?.minutesAfterPublish).toBe(3);
            expect(signupAndPhoto?.checkedIn).toBe(true);

            const photoOnly = events.find((e) => e.eventId === 102);
            expect(photoOnly?.minutesAfterPublish).toBeNull();
            expect(photoOnly?.minutesBeforeDeadline).toBeNull();
            expect(photoOnly?.signupHour).toBeNull();
            expect(photoOnly?.checkedIn).toBe(false);
        });
    });

    describe('isWrappedCommittee (teams excluded, real committees uncapped)', () => {
        it('excludes camera, webshop, cobo and hidden teams while keeping real committees, Bestuur and Kandi', () => {
            expect(isWrappedCommittee({ is_visible: false, azure_group_id: COMMITTEES.CAMERA })).toBe(false);
            expect(isWrappedCommittee({ is_visible: true, azure_group_id: COMMITTEES.CAMERA })).toBe(false);
            expect(isWrappedCommittee({ is_visible: false, azure_group_id: COMMITTEES.WEBSHOP })).toBe(false);
            expect(isWrappedCommittee({ is_visible: true, azure_group_id: COMMITTEES.COBO })).toBe(false);
            expect(isWrappedCommittee({ is_visible: false, azure_group_id: 'random-hidden-team' })).toBe(false);

            expect(isWrappedCommittee({ is_visible: true, azure_group_id: COMMITTEES.ICT })).toBe(true);
            expect(isWrappedCommittee({ is_visible: true, azure_group_id: COMMITTEES.BESTUUR })).toBe(true);
            expect(isWrappedCommittee({ is_visible: false, azure_group_id: COMMITTEES.KANDI })).toBe(false);

            // Echte commissies blijven onbegrensd in score
            const heavyCommitteeScore = computeWrappedScore({
                activities: 0,
                pubCrawls: 0,
                trips: 0,
                stickers: 0,
                merchItems: 0,
                committees: 6,
                committeeLeaders: 2,
                borrelbarClaimed: false,
                introParticipated: false,
                introLeader: false
            });
            expect(heavyCommitteeScore).toBe(14);
        });
    });

    describe('isAllowedTransactionEnvironment & hasValidLinkedSpendEntity', () => {
        it('allows only prod/production/legacy NULL environments and rejects orphaned test transactions', () => {
            expect(isAllowedTransactionEnvironment(null)).toBe(true);
            expect(isAllowedTransactionEnvironment('prod')).toBe(true);
            expect(isAllowedTransactionEnvironment('production')).toBe(true);
            expect(isAllowedTransactionEnvironment('development')).toBe(false);
            expect(isAllowedTransactionEnvironment('acceptance')).toBe(false);
            expect(isAllowedTransactionEnvironment('acc')).toBe(false);
            expect(isAllowedTransactionEnvironment('test')).toBe(false);

            // Wees-testtransactie zonder gekoppelde signup/order -> afgewezen
            expect(hasValidLinkedSpendEntity({
                environment: null,
                hasValidEventSignup: false,
                hasValidPubCrawlSignup: false,
                hasValidTripSignup: false,
                hasValidWebshopPreorder: false
            })).toBe(false);

            // Geldige gekoppelde event-signup in prod -> toegestaan
            expect(hasValidLinkedSpendEntity({
                environment: 'prod',
                hasValidEventSignup: true,
                hasValidPubCrawlSignup: false,
                hasValidTripSignup: false,
                hasValidWebshopPreorder: false
            })).toBe(true);

            // Gekoppelde signup maar in acceptance -> afgewezen
            expect(hasValidLinkedSpendEntity({
                environment: 'acceptance',
                hasValidEventSignup: true,
                hasValidPubCrawlSignup: false,
                hasValidTripSignup: false,
                hasValidWebshopPreorder: false
            })).toBe(false);
        });
    });

    describe('getAlternateSalveMundiEmail & isSignupTimeReliable', () => {
        it('mirrors @lid.salvemundi.nl and @salvemundi.nl case-insensitively and ignores other domains', () => {
            expect(getAlternateSalveMundiEmail('Jan.Jansen@lid.salvemundi.nl')).toBe('jan.jansen@salvemundi.nl');
            expect(getAlternateSalveMundiEmail('jan.jansen@salvemundi.nl')).toBe('jan.jansen@lid.salvemundi.nl');
            expect(getAlternateSalveMundiEmail('jan@gmail.com')).toBeNull();
            expect(getAlternateSalveMundiEmail('')).toBeNull();
            expect(getAlternateSalveMundiEmail(null)).toBeNull();
        });

        it('rejects pre-2026-07-09 imported signup timestamps and accepts timestamps from 2026-07-09 onward', () => {
            expect(isSignupTimeReliable('2026-04-24T12:00:00Z')).toBe(false);
            expect(isSignupTimeReliable('2026-07-08T23:59:59Z')).toBe(false);
            expect(isSignupTimeReliable('2026-07-09T00:00:00Z')).toBe(true);
            expect(isSignupTimeReliable(new Date('2026-09-15T18:30:00Z'))).toBe(true);
            expect(isSignupTimeReliable(null)).toBe(false);
            expect(isSignupTimeReliable('not-a-date')).toBe(false);
        });
    });

    describe('collectWrappedAttendanceDates', () => {
        it('expands multi-day events and trips, adds pub crawls and intro dates, deduplicates overlaps, and caps at effectiveEndDate', () => {
            const dates = collectWrappedAttendanceDates({
                events: [
                    // Meerdaags kamp
                    { startDate: '2026-11-13', endDate: '2026-11-15' },
                    // Omgekeerde einddatum (verzet event) -> valt veilig terug op startDate
                    { startDate: '2026-07-02', endDate: '2026-06-23' },
                    // Event dat over vandaag (2026-12-08) heen loopt -> 2026-12-09 wordt afgekapt
                    { startDate: '2026-12-08', endDate: '2026-12-09' },
                    // Overlappende datum met Intro
                    { startDate: '2026-08-28', endDate: '2026-08-28' }
                ],
                trips: [
                    { startDate: '2026-10-17', endDate: '2026-10-21' }
                ],
                pubCrawlDates: ['2026-07-13', '2026-11-19'],
                introDates: ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28'],
                window: { startDate: '2026-01-01', effectiveEndDate: '2026-12-08' }
            });

            expect(dates).toEqual([
                '2026-07-02',
                '2026-07-13',
                '2026-08-24',
                '2026-08-25',
                '2026-08-26',
                '2026-08-27',
                '2026-08-28',
                '2026-10-17',
                '2026-10-18',
                '2026-10-19',
                '2026-10-20',
                '2026-10-21',
                '2026-11-13',
                '2026-11-14',
                '2026-11-15',
                '2026-11-19',
                '2026-12-08'
            ]);
            // Geen duplicaat voor 2026-08-28, geen 2026-12-09 (toekomst), geen juni-dagen door omgekeerde einddatum
            expect(dates).not.toContain('2026-06-23');
            expect(dates).not.toContain('2026-12-09');
        });

        it('preserves endDate on photographer-only multi-day events via mergeActivityAttendance', () => {
            const { events } = mergeActivityAttendance(
                'user-1',
                [],
                [
                    {
                        eventId: 1097,
                        name: 'Piraten kamp',
                        date: '2026-06-12',
                        endDate: '2026-06-14',
                        committee: 'Kampcommissie',
                        status: 'approved',
                        assignedPhotographerUserId: 'user-1'
                    }
                ]
            );
            const dates = collectWrappedAttendanceDates({
                events: events.map((e) => ({ startDate: e.date, endDate: e.endDate })),
                trips: [],
                pubCrawlDates: [],
                introDates: [],
                window: { startDate: '2026-01-01', effectiveEndDate: '2026-12-08' }
            });
            expect(dates).toEqual(['2026-06-12', '2026-06-13', '2026-06-14']);
        });
    });
});
