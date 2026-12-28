import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Trip, TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import { COMMITTEES } from '@salvemundi/validations/permissions';
import { toInternationalPhoneNumber } from '@/shared/lib/countries';
import {
    buildInitialActivitySelections,
    buildLegacyActivityRedirectUrl,
    buildReisPaymentHref,
    calculateTripPricing,
    evaluatePaymentPageAccess,
    formatTripCurrency,
    getPaymentSummaryLabels,
    isSalveMundiEmail,
    resolveReisPageState,
    resolveTripCrewDiscountDisplay,
} from './index';

const baseTrip: Trip = {
    id: 42,
    name: 'Praag 2026',
    description: 'Een mooie reis',
    image: null,
    start_date: '2026-05-01',
    end_date: '2026-05-05',
    registration_start_date: '2026-03-01T12:00:00.000Z',
    registration_open: true,
    max_participants: 40,
    max_crew: 6,
    base_price: 250,
    crew_discount: 50,
    deposit_amount: 75,
    is_bus_trip: false,
    allow_deposit_payments: true,
    allow_final_payments: false,
    allow_group_selection: false,
    show_group_members: false,
    status: 'published',
    created_at: null,
    updated_at: null,
};

const sampleActivities: TripActivity[] = [
    {
        id: 101,
        trip_id: 42,
        name: 'Brouwerijbezoek',
        description: 'Rondleiding',
        price: 15,
        is_active: true,
        max_participants: 30,
        max_selections: 1,
        image: null,
        created_at: null,
        updated_at: null,
        options: [
            { id: 'opt-beer', name: 'Met proeverij', price: 7.5 },
            { id: 'opt-zero', name: 'Alcoholvrij', price: 0 },
        ],
    },
    {
        id: 102,
        trip_id: 42,
        name: 'Boottocht',
        description: 'Avondvaart',
        price: 20,
        is_active: true,
        max_participants: 40,
        max_selections: 0,
        image: null,
        created_at: null,
        updated_at: null,
        options: [],
    },
];

void describe('resolveReisPageState (5 publieke reis-states)', () => {
    void it('geeft no_trip terug als er geen actieve reis is', () => {
        const res = resolveReisPageState({
            nextTrip: null,
            isReisEnabled: true,
            participantsCount: 0,
            userSignup: null,
        });
        assert.equal(res.state, 'no_trip');
        assert.equal(res.canSignUp, false);
        assert.equal(res.isFull, false);
        assert.equal(res.spotsLeft, null);
    });

    void it('geeft closed terug als inschrijving gesloten of nog niet open is', () => {
        const res = resolveReisPageState({
            nextTrip: {
                ...baseTrip,
                registration_open: false,
                registration_start_date: '2026-04-01T12:00:00.000Z',
            },
            isReisEnabled: true,
            participantsCount: 10,
            userSignup: null,
            now: new Date('2026-03-15T10:00:00.000Z'),
        });
        assert.equal(res.state, 'closed');
        assert.equal(res.canSignUp, false);
        assert.equal(res.isWaitingForDate, true);
    });

    void it('geeft open terug met resterende plekken wanneer inschrijving open en niet vol is', () => {
        const res = resolveReisPageState({
            nextTrip: baseTrip,
            isReisEnabled: true,
            participantsCount: 28,
            userSignup: null,
            now: new Date('2026-03-15T10:00:00.000Z'),
        });
        assert.equal(res.state, 'open');
        assert.equal(res.canSignUp, true);
        assert.equal(res.isFull, false);
        assert.equal(res.spotsLeft, 12);
    });

    void it('geeft full_waitlist terug zodra participantsCount >= max_participants (P0 fix)', () => {
        const res = resolveReisPageState({
            nextTrip: baseTrip,
            isReisEnabled: true,
            participantsCount: 40,
            userSignup: null,
            now: new Date('2026-03-15T10:00:00.000Z'),
        });
        assert.equal(res.state, 'full_waitlist');
        assert.equal(res.canSignUp, true);
        assert.equal(res.isFull, true);
        assert.equal(res.spotsLeft, 0);
    });

    void it('geeft signed_up terug voor ingelogde gebruiker met actieve inschrijving', () => {
        const res = resolveReisPageState({
            nextTrip: baseTrip,
            isReisEnabled: true,
            participantsCount: 40,
            userSignup: { id: 7, status: 'confirmed' },
        });
        assert.equal(res.state, 'signed_up');
    });

    void it('behandelt lege/null capaciteit en participantsCount === 0 zonder crash', () => {
        const res = resolveReisPageState({
            nextTrip: {
                ...baseTrip,
                max_participants: 0,
                registration_start_date: null,
            },
            isReisEnabled: true,
            participantsCount: 0,
            userSignup: null,
        });
        assert.equal(res.state, 'open');
        assert.equal(res.isFull, false);
        assert.equal(res.spotsLeft, null);
        assert.equal(res.isWaitingForDate, false);
    });
});

void describe('calculateTripPricing & getPaymentSummaryLabels', () => {
    void it('berekent aanbetaling, restbetaling (deposit_paid: true) en volledige betaling (deposit_paid: false)', () => {
        const selections = [{ activityId: 101, options: { 'opt-beer': true } }];

        const depositRes = calculateTripPricing(baseTrip, 'participant', selections, sampleActivities, 'deposit', false);
        assert.equal(depositRes.total, 272.5);
        assert.equal(depositRes.toPayNow, 75);
        assert.equal(depositRes.isFullPayment, false);
        assert.equal(getPaymentSummaryLabels('deposit', false).dueLabel, 'Nu te voldoen (Aanbetaling)');
        assert.equal(getPaymentSummaryLabels('deposit', false).showDepositDeduction, false);

        const finalAfterDeposit = calculateTripPricing(baseTrip, 'participant', selections, sampleActivities, 'final', true);
        assert.equal(finalAfterDeposit.total, 272.5);
        assert.equal(finalAfterDeposit.remaining, 197.5);
        assert.equal(finalAfterDeposit.toPayNow, 197.5);
        assert.equal(finalAfterDeposit.isFullPayment, false);
        assert.equal(getPaymentSummaryLabels('final', true).dueLabel, 'Nu te voldoen (Restbetaling)');
        assert.equal(getPaymentSummaryLabels('final', true).showDepositDeduction, true);

        const fullWithoutDeposit = calculateTripPricing(baseTrip, 'crew', selections, sampleActivities, 'final', false);
        assert.equal(fullWithoutDeposit.discount, 50);
        assert.equal(fullWithoutDeposit.total, 222.5);
        assert.equal(fullWithoutDeposit.remaining, 222.5);
        assert.equal(fullWithoutDeposit.toPayNow, 222.5);
        assert.equal(fullWithoutDeposit.isFullPayment, true);
        assert.equal(
            getPaymentSummaryLabels('final', false).dueLabel,
            'Nu te voldoen (Volledige betaling, incl. aanbetaling)'
        );
        assert.equal(getPaymentSummaryLabels('final', false).showDepositDeduction, false);
        assert.match(formatTripCurrency(fullWithoutDeposit.toPayNow), /222,50/);
    });
});

void describe('buildInitialActivitySelections (behoud van subopties)', () => {
    void it('behoudt bestaande selected_options (object en JSON-string) en filtert inactieve activiteiten', () => {
        const selections = buildInitialActivitySelections(
            [
                { trip_activity_id: 101, selected_options: { 'opt-beer': true, 'opt-zero': false } },
                { trip_activity_id: 102, selected_options: '{"extra":true}' },
                { trip_activity_id: 999, selected_options: { ignored: true } },
            ],
            sampleActivities
        );

        assert.deepEqual(selections, [
            { activityId: 101, options: { 'opt-beer': true } },
            { activityId: 102, options: { extra: true } },
        ]);
    });

    void it('verwerkt lege selecties en ongeldige JSON-opties veilig zonder crash', () => {
        assert.deepEqual(buildInitialActivitySelections([], sampleActivities), []);
        const withBrokenJson = buildInitialActivitySelections(
            [{ trip_activity_id: 101, selected_options: '{invalid-json' }],
            sampleActivities
        );
        assert.deepEqual(withBrokenJson, [{ activityId: 101, options: {} }]);
    });
});

void describe('isSalveMundiEmail', () => {
    void it('herkent @salvemundi.nl en @lid.salvemundi.nl case-insensitive en met spaties', () => {
        assert.equal(isSalveMundiEmail('  Jan.Jansen@SalveMundi.NL  '), true);
        assert.equal(isSalveMundiEmail('piet@LID.salvemundi.nl'), true);
    });

    void it('geeft false voor externe adressen, spoofing en lege invoer', () => {
        assert.equal(isSalveMundiEmail('jan@gmail.com'), false);
        assert.equal(isSalveMundiEmail('jan@fake-salvemundi.nl'), false);
        assert.equal(isSalveMundiEmail('@salvemundi.nl'), false);
        assert.equal(isSalveMundiEmail(''), false);
        assert.equal(isSalveMundiEmail(null), false);
    });
});

void describe('evaluatePaymentPageAccess (status-guards)', () => {
    void it('blokkeert cancelled, registered en waitlist op aanbetaling en restbetaling', () => {
        const cancelledDeposit = evaluatePaymentPageAccess({
            paymentType: 'deposit',
            signup: { status: 'cancelled', role: 'participant', deposit_paid: false, full_payment_paid: false },
            trip: baseTrip,
        });
        assert.equal(cancelledDeposit.action, 'denied');

        const registeredDeposit = evaluatePaymentPageAccess({
            paymentType: 'deposit',
            signup: { status: 'registered', role: 'participant', deposit_paid: false, full_payment_paid: false },
            trip: baseTrip,
        });
        assert.equal(registeredDeposit.action, 'denied');

        const waitlistFinal = evaluatePaymentPageAccess({
            paymentType: 'final',
            signup: { status: 'waitlist', role: 'participant', deposit_paid: false, full_payment_paid: false },
            trip: baseTrip,
        });
        assert.equal(waitlistFinal.action, 'waitlist');
    });

    void it('stuurt deposit_paid op aanbetaling door naar restbetaling en staat geldige confirmed toe', () => {
        const redirectFinal = evaluatePaymentPageAccess({
            paymentType: 'deposit',
            signup: { status: 'confirmed', role: 'participant', deposit_paid: true, full_payment_paid: false },
            trip: baseTrip,
        });
        assert.equal(redirectFinal.action, 'redirect_final');

        const allowedDeposit = evaluatePaymentPageAccess({
            paymentType: 'deposit',
            signup: { status: 'confirmed', role: 'participant', deposit_paid: false, full_payment_paid: false },
            trip: baseTrip,
        });
        assert.equal(allowedDeposit.action, 'allow');

        const alreadyPaid = evaluatePaymentPageAccess({
            paymentType: 'final',
            signup: { status: 'confirmed', role: 'participant', deposit_paid: true, full_payment_paid: true },
            trip: baseTrip,
        });
        assert.equal(alreadyPaid.action, 'already_paid');
    });
});

void describe('buildLegacyActivityRedirectUrl', () => {
    void it('behoudt geldig token en laat leeg of ongeldig token weg', () => {
        assert.equal(
            buildLegacyActivityRedirectUrl('123', 'abc_token-1'),
            '/reis/betalen/restbetaling?id=123&t=abc_token-1'
        );
        assert.equal(buildLegacyActivityRedirectUrl('123', ''), '/reis/betalen/restbetaling?id=123');
        assert.equal(buildLegacyActivityRedirectUrl('123', '   '), '/reis/betalen/restbetaling?id=123');
        assert.equal(buildLegacyActivityRedirectUrl('123', 'bad token'), '/reis/betalen/restbetaling?id=123');
        assert.equal(buildLegacyActivityRedirectUrl('not-a-number', 'tok'), '/reis');
    });
});

void describe('buildReisPaymentHref (schone URLs voor ingelogde gebruikers vs. gasten)', () => {
    void it('laat ?id= weg voor ingelogde gebruikers zonder accessToken', () => {
        assert.equal(
            buildReisPaymentHref('deposit', { signupId: 42 }),
            '/reis/betalen/aanbetaling'
        );
        assert.equal(
            buildReisPaymentHref('final', { signupId: 42 }),
            '/reis/betalen/restbetaling'
        );
        assert.equal(
            buildReisPaymentHref('final', { signupId: 42, step: 'groups' }),
            '/reis/betalen/restbetaling?step=groups'
        );
    });

    void it('behoudt ?id= en &t= voor gasten met accessToken', () => {
        assert.equal(
            buildReisPaymentHref('deposit', { signupId: 42, accessToken: 'tok-abc' }),
            '/reis/betalen/aanbetaling?id=42&t=tok-abc'
        );
        assert.equal(
            buildReisPaymentHref('final', { signupId: 42, accessToken: 'tok-abc', step: 'groups' }),
            '/reis/betalen/restbetaling?id=42&step=groups&t=tok-abc'
        );
    });
});

void describe('toInternationalPhoneNumber (PhoneInput prefill normalisatie)', () => {
    void it('normaliseert 06-, 6-, 0031- en +31-nummers consequent naar +landcode formaat', () => {
        assert.equal(toInternationalPhoneNumber('0636598109'), '+31 636598109');
        assert.equal(toInternationalPhoneNumber('6 36598109'), '+31 636598109');
        assert.equal(toInternationalPhoneNumber('+31636598109'), '+31 636598109');
        assert.equal(toInternationalPhoneNumber('+31 6 36598109'), '+31 636598109');
        assert.equal(toInternationalPhoneNumber('0031 6 36598109'), '+31 636598109');
        assert.equal(toInternationalPhoneNumber('+32 470 12 34 56'), '+32 470123456');
        assert.equal(toInternationalPhoneNumber(''), '');
        assert.equal(toInternationalPhoneNumber(null), '');
    });
});

void describe('resolveTripCrewDiscountDisplay', () => {
    void it('verbergt korting voor gasten en bij crew_discount <= 0, toont teaser voor leden en eligible voor REIS-commissieleden', () => {
        assert.equal(
            resolveTripCrewDiscountDisplay({ isLoggedIn: false, committees: null, crewDiscount: 50 }),
            'hidden'
        );
        assert.equal(
            resolveTripCrewDiscountDisplay({
                isLoggedIn: false,
                committees: [{ azure_group_id: COMMITTEES.REIS }],
                crewDiscount: 50,
            }),
            'hidden'
        );
        assert.equal(
            resolveTripCrewDiscountDisplay({ isLoggedIn: true, committees: [], crewDiscount: 50 }),
            'teaser'
        );
        assert.equal(
            resolveTripCrewDiscountDisplay({
                isLoggedIn: true,
                committees: [{ azure_group_id: COMMITTEES.BESTUUR }],
                crewDiscount: 50,
            }),
            'teaser'
        );
        assert.equal(
            resolveTripCrewDiscountDisplay({
                isLoggedIn: true,
                committees: [{ azure_group_id: COMMITTEES.REIS }],
                crewDiscount: 50,
            }),
            'eligible'
        );
        assert.equal(
            resolveTripCrewDiscountDisplay({
                isLoggedIn: true,
                committees: [{ azure_group_id: COMMITTEES.REIS }],
                crewDiscount: 0,
            }),
            'hidden'
        );
        assert.equal(
            resolveTripCrewDiscountDisplay({
                isLoggedIn: true,
                committees: [],
                crewDiscount: -10,
            }),
            'hidden'
        );
    });
});
