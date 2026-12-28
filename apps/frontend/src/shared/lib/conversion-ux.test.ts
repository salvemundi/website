import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    calculatePaybackSummary,
    formatSignupCounterPreview,
    getAcademicYearStartIso,
    getActivitySocialProof,
    getDaysUntilDate,
    getIntroSocialProof,
    getMemberDiscountInfo,
    isActivityClosedOrPast,
    resolveHeroGuestState,
    selectPaybackActivities,
    type HeroActivityCandidate,
    type RawPaybackEvent,
} from './conversion-ux';

void describe('getActivitySocialProof', () => {
    void it('hides social proof below threshold of 5 signups', () => {
        assert.equal(getActivitySocialProof(null, 40), null);
        assert.equal(getActivitySocialProof(0, 40), null);
        assert.equal(getActivitySocialProof(4, 40), null);
        assert.equal(getActivitySocialProof(4, null), null);
    });

    void it('shows signup count when >= 5 and no max_sign_ups is set', () => {
        assert.equal(getActivitySocialProof(5, null), '5 aanmeldingen');
        assert.equal(getActivitySocialProof(24, null), '24 aanmeldingen');
    });

    void it('shows remaining spots when >= 5 and max_sign_ups is set, and always shows Vol when full (never negative)', () => {
        assert.equal(getActivitySocialProof(32, 40), 'Nog 8 van 40 plekken');
        assert.equal(getActivitySocialProof(40, 40), 'Vol');
        assert.equal(getActivitySocialProof(42, 40), 'Vol');
        assert.equal(getActivitySocialProof(3, 3), 'Vol');
        assert.equal(getActivitySocialProof(2, 3), null);
    });

    void it('hides counter when showSignupCounter is false or event is past/closed', () => {
        assert.equal(getActivitySocialProof(25, 40, { showSignupCounter: false }), null);
        assert.equal(getActivitySocialProof(40, 40, { showSignupCounter: false }), null);
        assert.equal(getActivitySocialProof(25, 40, { isPastOrClosed: true }), null);
        assert.equal(getActivitySocialProof(40, 40, { isPastOrClosed: true }), null);
    });

    void it('supports custom count threshold and defaults null to 5', () => {
        assert.equal(getActivitySocialProof(9, null, { thresholdType: 'count', thresholdValue: 10 }), null);
        assert.equal(getActivitySocialProof(10, null, { thresholdType: 'count', thresholdValue: 10 }), '10 aanmeldingen');
        assert.equal(getActivitySocialProof(4, null, { thresholdType: null, thresholdValue: null }), null);
        assert.equal(getActivitySocialProof(5, null, { thresholdType: null, thresholdValue: null }), '5 aanmeldingen');
        assert.equal(getActivitySocialProof(3, 3, { thresholdType: 'count', thresholdValue: 10 }), 'Vol');
    });

    void it('supports percentage threshold with safe fallback when max_sign_ups is missing', () => {
        assert.equal(getActivitySocialProof(19, 40, { thresholdType: 'percentage', thresholdValue: 50 }), null);
        assert.equal(
            getActivitySocialProof(20, 40, { thresholdType: 'percentage', thresholdValue: 50 }),
            'Nog 20 van 40 plekken'
        );
        assert.equal(getActivitySocialProof(4, null, { thresholdType: 'percentage', thresholdValue: 50 }), null);
        assert.equal(
            getActivitySocialProof(5, null, { thresholdType: 'percentage', thresholdValue: 50 }),
            '5 aanmeldingen'
        );
    });

    void it('formats live counter preview for beheer UI', () => {
        assert.equal(
            formatSignupCounterPreview({ maxSignUps: 40, thresholdType: 'percentage', thresholdValue: 50 }),
            'Zichtbaar vanaf 20 van de 40 aanmeldingen (50%)'
        );
        assert.equal(
            formatSignupCounterPreview({ maxSignUps: null, thresholdType: 'count', thresholdValue: 10 }),
            'Zichtbaar vanaf 10 aanmeldingen'
        );
        assert.equal(
            formatSignupCounterPreview({ maxSignUps: null, thresholdType: null, thresholdValue: null }),
            'Zichtbaar vanaf 5 aanmeldingen'
        );
    });

    void it('detects past or registration-closed activities', () => {
        const now = new Date('2026-08-10T12:00:00Z');
        assert.equal(isActivityClosedOrPast({ event_date: '2026-08-01' }, now), true);
        assert.equal(
            isActivityClosedOrPast({ event_date: '2026-08-20', registration_deadline: '2026-08-09T23:59:00Z' }, now),
            true
        );
        assert.equal(
            isActivityClosedOrPast({ event_date: '2026-08-20', registration_deadline: '2026-08-15T23:59:00Z' }, now),
            false
        );
    });
});

void describe('getIntroSocialProof & getDaysUntilDate', () => {
    void it('hides intro signup count below threshold of 10 and shows at >= 10', () => {
        assert.equal(getIntroSocialProof(0), null);
        assert.equal(getIntroSocialProof(9), null);
        assert.equal(getIntroSocialProof(10), '10 eerstejaars gaan al mee');
        assert.equal(getIntroSocialProof(48), '48 eerstejaars gaan al mee');
    });

    void it('computes non-negative days until intro start date', () => {
        const now = new Date('2026-08-10T10:00:00Z');
        assert.equal(getDaysUntilDate('2026-08-24', now), 14);
        assert.equal(getDaysUntilDate('2026-08-10', now), 0);
        assert.equal(getDaysUntilDate('2026-08-01', now), null);
        assert.equal(getDaysUntilDate(null, now), null);
    });
});

void describe('getMemberDiscountInfo', () => {
    void it('returns member discount details when non-member price exceeds member price', () => {
        const wholeEuro = getMemberDiscountInfo('5.00', '10.00', false);
        assert.ok(wholeEuro);
        assert.equal(wholeEuro.savings, 5);
        assert.equal(wholeEuro.label, '€5 goedkoper als lid');
        assert.equal(wholeEuro.priceComparisonLabel, 'Leden €5 · Niet-leden €10');

        const cents = getMemberDiscountInfo('0.00', '2.50', false);
        assert.ok(cents);
        assert.equal(cents.savings, 2.5);
        assert.equal(cents.label, '€2,50 goedkoper als lid');
        assert.equal(cents.priceComparisonLabel, 'Leden gratis · Niet-leden €2,50');
    });

    void it('returns null when there is no discount, event is only for members, user is active member, or event is past/closed', () => {
        assert.equal(getMemberDiscountInfo('5.00', '5.00', false), null);
        assert.equal(getMemberDiscountInfo('10.00', '5.00', false), null);
        assert.equal(getMemberDiscountInfo('5.00', '15.00', true), null);
        assert.equal(getMemberDiscountInfo('5.00', '15.00', false, { isActiveMember: true }), null);
        assert.equal(getMemberDiscountInfo('5.00', '15.00', false, { isPastOrClosed: true }), null);
    });
});

void describe('resolveHeroGuestState', () => {
    const now = new Date('2026-08-10T12:00:00Z');

    const sampleEvents: HeroActivityCandidate[] = [
        {
            id: 'trip-1',
            name: 'Studiereis Praag',
            custom_url: '/reis',
            event_date: '2026-08-15',
            price_members: '250.00',
            price_non_members: '300.00',
            only_members: true,
            signup_count: 30,
        },
        {
            id: 10,
            name: 'Alleen Leden LAN',
            event_date: '2026-08-16',
            price_members: '5.00',
            price_non_members: '15.00',
            only_members: true,
            signup_count: 20,
        },
        {
            id: 11,
            name: 'Open Borrel',
            event_date: '2026-08-18',
            price_members: '0.00',
            price_non_members: '0.00',
            only_members: false,
            signup_count: 12,
        },
        {
            id: 12,
            name: 'Bowlen met Korting',
            event_date: '2026-08-22',
            price_members: '5.00',
            price_non_members: '12.50',
            only_members: false,
            max_sign_ups: 40,
            signup_count: 32,
        },
    ];

    void it('prioritizes Intro mode when studentSignupsOpen is true and respects the 10-signup threshold', () => {
        const belowThreshold = resolveHeroGuestState({
            intro: { studentSignupsOpen: true, signupCount: 9, startDate: '2026-08-24' },
            upcomingEvents: sampleEvents,
            now,
        });
        assert.equal(belowThreshold.mode, 'intro');
        assert.equal(belowThreshold.signupCountLabel, null);
        assert.equal(belowThreshold.daysUntilStart, 14);

        const aboveThreshold = resolveHeroGuestState({
            intro: { studentSignupsOpen: true, signupCount: 25, startDate: '2026-08-24' },
            upcomingEvents: sampleEvents,
            now,
        });
        assert.equal(aboveThreshold.mode, 'intro');
        assert.equal(aboveThreshold.signupCountLabel, '25 eerstejaars gaan al mee');
    });

    void it('selects earliest public event even without member discount and flags skipped trips/only_members', () => {
        const result = resolveHeroGuestState({
            intro: { studentSignupsOpen: false, signupCount: 50, startDate: '2026-08-24' },
            upcomingEvents: sampleEvents,
            now,
        });

        assert.equal(result.mode, 'activity');
        assert.equal(result.activity.id, 11);
        assert.equal(result.discount, null);
        assert.equal(result.socialProof, '12 aanmeldingen');
        assert.equal(result.hasSkippedEarlierEvent, true);
    });

    void it('does not flag skipped earlier event when the earliest upcoming event is public, and keeps its discount if present', () => {
        const publicFirstEvents = sampleEvents.filter((e) => !e.only_members);
        const withoutDiscount = resolveHeroGuestState({
            intro: { studentSignupsOpen: false, signupCount: 0, startDate: null },
            upcomingEvents: publicFirstEvents,
            now,
        });

        assert.equal(withoutDiscount.mode, 'activity');
        assert.equal(withoutDiscount.activity.id, 11);
        assert.equal(withoutDiscount.discount, null);
        assert.equal(withoutDiscount.hasSkippedEarlierEvent, false);

        const withDiscount = resolveHeroGuestState({
            intro: { studentSignupsOpen: false, signupCount: 0, startDate: null },
            upcomingEvents: publicFirstEvents.slice(1),
            now,
        });

        assert.equal(withDiscount.mode, 'activity');
        assert.equal(withDiscount.activity.id, 12);
        assert.equal(withDiscount.discount?.savings, 7.5);
        assert.equal(withDiscount.socialProof, 'Nog 8 van 40 plekken');
        assert.equal(withDiscount.hasSkippedEarlierEvent, false);
    });

    void it('returns fallback mode when intro is closed and no public upcoming events exist', () => {
        const result = resolveHeroGuestState({
            intro: { studentSignupsOpen: false, signupCount: 0, startDate: null },
            upcomingEvents: sampleEvents.filter((e) => e.only_members),
            now,
        });

        assert.equal(result.mode, 'fallback');
    });
});

void describe('payback calculator helpers', () => {
    void it('computes academic year start correctly across August boundary', () => {
        assert.equal(getAcademicYearStartIso(new Date('2026-03-15T12:00:00Z')), '2025-08-01');
        assert.equal(getAcademicYearStartIso(new Date('2026-08-01T12:00:00Z')), '2026-08-01');
        assert.equal(getAcademicYearStartIso(new Date('2026-12-17T12:00:00Z')), '2026-08-01');
    });

    void it('fills quiet agenda with recent past paid events from this academic year and handles only_members honestly', () => {
        const now = new Date('2026-12-17T12:00:00Z');
        const rawEvents: RawPaybackEvent[] = [
            {
                id: 1,
                name: 'Oud Vorig Jaar',
                event_date: '2026-05-10',
                price_members: '5.00',
                price_non_members: '15.00',
                only_members: false,
            },
            {
                id: 2,
                name: 'Eerder Dit Jaar 1',
                event_date: '2026-09-20',
                price_members: '5.00',
                price_non_members: '10.00',
                only_members: false,
            },
            {
                id: 3,
                name: 'Eerder Dit Jaar 2',
                event_date: '2026-11-05',
                price_members: '2.50',
                price_non_members: '10.00',
                only_members: false,
            },
            {
                id: 4,
                name: 'Aankomend Bowlen',
                event_date: '2027-01-15',
                price_members: '7.50',
                price_non_members: '15.00',
                only_members: false,
            },
            {
                id: 5,
                name: 'Alleen Leden Workshop',
                event_date: '2027-01-20',
                price_members: '0.00',
                price_non_members: '0.00',
                only_members: true,
            },
            {
                id: 6,
                name: 'Studiereis',
                event_date: '2027-04-01',
                price_members: '250.00',
                price_non_members: '300.00',
                only_members: true,
                custom_url: '/reis',
            },
        ];

        const selected = selectPaybackActivities(rawEvents, now);

        assert.deepEqual(selected.map((item) => item.id), ['4', '3', '2', '5']);
        assert.equal(selected.find((item) => item.id === '1'), undefined);
        assert.equal(selected.find((item) => item.id === '6'), undefined);
        assert.equal(selected.find((item) => item.id === '3')?.isPast, true);
        assert.equal(selected.find((item) => item.id === '4')?.isPast, false);
        assert.equal(selected.find((item) => item.id === '5')?.savings, null);
        assert.equal(selected.find((item) => item.id === '5')?.onlyMembers, true);
    });

    void it('calculates payback summary against €20/yr and excludes only_members from fake €0 savings', () => {
        const now = new Date('2026-12-17T12:00:00Z');
        const items = selectPaybackActivities(
            [
                {
                    id: 10,
                    name: 'Gala',
                    event_date: '2027-02-01',
                    price_members: '15.00',
                    price_non_members: '25.00',
                    only_members: false,
                },
                {
                    id: 11,
                    name: 'Lasergamen',
                    event_date: '2027-02-15',
                    price_members: '5.00',
                    price_non_members: '15.00',
                    only_members: false,
                },
                {
                    id: 12,
                    name: 'Ledenavond',
                    event_date: '2027-02-20',
                    price_members: '0.00',
                    price_non_members: '0.00',
                    only_members: true,
                },
            ],
            now
        );

        const singleStandard = calculatePaybackSummary(items, ['10', '12']);
        assert.equal(singleStandard.targetAmount, 20);
        assert.equal(singleStandard.totalSavings, 10);
        assert.equal(singleStandard.remainingAmount, 10);
        assert.equal(singleStandard.progressPercent, 50);
        assert.equal(singleStandard.isEarnedBack, false);
        assert.equal(singleStandard.selectedOnlyMembersCount, 1);

        const bothStandard = calculatePaybackSummary(items, ['10', '11']);
        assert.equal(bothStandard.targetAmount, 20);
        assert.equal(bothStandard.totalSavings, 20);
        assert.equal(bothStandard.remainingAmount, 0);
        assert.equal(bothStandard.progressPercent, 100);
        assert.equal(bothStandard.isEarnedBack, true);
    });
});
