import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildBeheerReisHref,
    getStatusBadge,
    getStatusChangeConfirmMessage,
    isTripArchived,
    parseOptionalFormBoolean,
    parseRequiredFormBoolean,
    partitionBeheerTrips,
    resolveSelectedBeheerTrip,
    shouldConfirmStatusChange,
    type BeheerTripSummary,
} from './trip-beheer.utils';

const NOW = new Date('2026-06-15T12:00:00Z');

const TRIPS: BeheerTripSummary[] = [
    {
        id: 1,
        name: 'Praag 2024',
        start_date: '2024-10-10',
        end_date: '2024-10-15',
        status: 'published',
    },
    {
        id: 2,
        name: 'Boedapest 2025',
        start_date: '2025-10-12',
        end_date: '2025-10-18',
        status: 'published',
    },
    {
        id: 3,
        name: 'Lissabon 2026',
        start_date: '2026-10-10',
        end_date: '2026-10-17',
        status: 'published',
    },
    {
        id: 4,
        name: 'Krakau 2027',
        start_date: '2027-04-01',
        end_date: '2027-04-06',
        status: 'published',
    },
];

void describe('beheer reis active vs archived trip selection', () => {
    void it('picks the earliest upcoming active trip by default and separates archived trips', () => {
        const partitioned = partitionBeheerTrips(TRIPS, NOW);
        assert.deepEqual(
            partitioned.activeTrips.map((t) => t.id),
            [3, 4]
        );
        assert.deepEqual(
            partitioned.archivedTrips.map((t) => t.id),
            [2, 1]
        );
        assert.equal(partitioned.defaultTrip?.id, 3);

        const resolved = resolveSelectedBeheerTrip(TRIPS, undefined, NOW);
        assert.equal(resolved.selectedTrip?.id, 3);
        assert.equal(resolved.isArchived, false);
        assert.equal(resolved.notFound, false);
    });

    void it('marks explicitly selected archived trip as archived and flags unknown tripId as notFound', () => {
        const archivedResolved = resolveSelectedBeheerTrip(TRIPS, '2', NOW);
        assert.equal(archivedResolved.selectedTrip?.id, 2);
        assert.equal(archivedResolved.isArchived, true);
        assert.equal(archivedResolved.notFound, false);

        const missing = resolveSelectedBeheerTrip(TRIPS, '999', NOW);
        assert.equal(missing.notFound, true);
        assert.equal(missing.selectedTrip, null);

        const invalid = resolveSelectedBeheerTrip(TRIPS, 'abc', NOW);
        assert.equal(invalid.notFound, true);
    });

    void it('returns null selectedTrip when only archived trips exist without tripId, while allowing explicit archived selection', () => {
        const onlyArchived: BeheerTripSummary[] = [
            {
                id: 1,
                name: 'Praag 2024',
                start_date: '2024-10-10',
                end_date: '2024-10-15',
                status: 'published',
            },
            {
                id: 5,
                name: 'Boedapest 2025',
                start_date: '2025-10-12',
                end_date: '2025-10-18',
                status: 'published',
            },
        ];

        const resolvedWithoutParam = resolveSelectedBeheerTrip(onlyArchived, undefined, NOW);
        assert.equal(resolvedWithoutParam.selectedTrip, null);
        assert.equal(resolvedWithoutParam.defaultTrip, null);
        assert.equal(resolvedWithoutParam.isArchived, false);
        assert.equal(resolvedWithoutParam.notFound, false);
        assert.equal(resolvedWithoutParam.activeTrips.length, 0);
        assert.equal(resolvedWithoutParam.archivedTrips.length, 2);

        const resolvedExplicitArchived = resolveSelectedBeheerTrip(onlyArchived, '5', NOW);
        assert.equal(resolvedExplicitArchived.selectedTrip?.id, 5);
        assert.equal(resolvedExplicitArchived.isArchived, true);
        assert.equal(resolvedExplicitArchived.notFound, false);

        const oneActiveOneArchived = [onlyArchived[1], TRIPS[2]];
        const resolvedActive = resolveSelectedBeheerTrip(oneActiveOneArchived, undefined, NOW);
        assert.equal(resolvedActive.selectedTrip?.id, 3);
        assert.equal(resolvedActive.isArchived, false);
        assert.equal(resolvedActive.notFound, false);

        const resolvedEmpty = resolveSelectedBeheerTrip([], undefined, NOW);
        assert.equal(resolvedEmpty.selectedTrip, null);
        assert.equal(resolvedEmpty.isArchived, false);
        assert.equal(resolvedEmpty.notFound, false);

        assert.equal(
            isTripArchived({ id: 9, name: 'Archief', status: 'archived', start_date: '2027-01-01' }, NOW),
            true
        );
    });
});

void describe('FormData boolean helpers', () => {
    void it('leaves missing keys undefined on partial updates so existing true values are not reset', () => {
        const partialPayload = { name: 'Studiereis 2026' };
        assert.equal(parseOptionalFormBoolean(partialPayload, 'registration_open'), undefined);
        assert.equal(parseOptionalFormBoolean(partialPayload, 'deposit_paid'), undefined);
    });

    void it('parses explicit on/off and true/false values accurately', () => {
        assert.equal(parseOptionalFormBoolean({ registration_open: 'on' }, 'registration_open'), true);
        assert.equal(parseOptionalFormBoolean({ registration_open: 'true' }, 'registration_open'), true);
        assert.equal(parseOptionalFormBoolean({ registration_open: 'off' }, 'registration_open'), false);
        assert.equal(parseOptionalFormBoolean({ registration_open: 'false' }, 'registration_open'), false);
        assert.equal(parseRequiredFormBoolean({}, 'show_group_members', true), true);
        assert.equal(parseRequiredFormBoolean({ show_group_members: 'off' }, 'show_group_members', true), false);
    });
});

void describe('status labels, confirmation rules, and href builder', () => {
    void it('returns Dutch labels and requires confirmation only when moving to cancelled or waitlist', () => {
        assert.equal(getStatusBadge('confirmed').label, 'Bevestigd');
        assert.equal(getStatusBadge('waitlist').label, 'Wachtlijst');
        assert.equal(getStatusBadge('cancelled').label, 'Geannuleerd');

        assert.equal(shouldConfirmStatusChange('confirmed', 'cancelled'), true);
        assert.equal(shouldConfirmStatusChange('confirmed', 'waitlist'), true);
        assert.equal(shouldConfirmStatusChange('cancelled', 'cancelled'), false);
        assert.equal(shouldConfirmStatusChange('registered', 'confirmed'), false);

        assert.match(getStatusChangeConfirmMessage('cancelled'), /kamer- en busindeling/i);
        assert.equal(buildBeheerReisHref('/beheer/reis/mail', 42), '/beheer/reis/mail?tripId=42');
        assert.equal(buildBeheerReisHref('/beheer/reis/mail', null), '/beheer/reis/mail');
    });
});
