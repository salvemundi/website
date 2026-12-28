import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    formatSeasonalEffectsLabel,
    getAmsterdamMonthDay,
    isBirthdayTodayInAmsterdam,
    parsePreviewEffectIds,
    resolveScheduledSeasonalEffects,
    resolveSeasonalEffectState,
    serializePreviewEffectIds,
} from './seasonal-effects';

void describe('seasonal-effects Europe/Amsterdam datumlogica', () => {
    void it('activeert Oud & Nieuw exact vanaf 31 dec 00:00 CET t/m 1 jan 23:59:59 CET', () => {
        // 30 dec 23:59:59 CET = 30 dec 22:59:59 UTC
        const beforeStart = new Date('2026-12-30T22:59:59Z');
        assert.equal(getAmsterdamMonthDay(beforeStart), '12-30');
        assert.deepEqual(resolveScheduledSeasonalEffects(beforeStart).map((e) => e.id), []);

        // 31 dec 00:00:00 CET = 30 dec 23:00:00 UTC
        const exactStart = new Date('2026-12-30T23:00:00Z');
        assert.equal(getAmsterdamMonthDay(exactStart), '12-31');
        assert.deepEqual(resolveScheduledSeasonalEffects(exactStart).map((e) => e.id), ['new-year']);

        // 1 jan 00:00:00 CET = 31 dec 23:00:00 UTC
        const midnightNewYear = new Date('2026-12-31T23:00:00Z');
        assert.equal(getAmsterdamMonthDay(midnightNewYear), '01-01');
        assert.deepEqual(resolveScheduledSeasonalEffects(midnightNewYear).map((e) => e.id), ['new-year']);

        // 1 jan 23:59:59 CET = 1 jan 22:59:59 UTC
        const endOfNewYear = new Date('2027-01-01T22:59:59Z');
        assert.equal(getAmsterdamMonthDay(endOfNewYear), '01-01');
        assert.deepEqual(resolveScheduledSeasonalEffects(endOfNewYear).map((e) => e.id), ['new-year']);

        // 2 jan 00:00:00 CET = 1 jan 23:00:00 UTC
        const afterEnd = new Date('2027-01-01T23:00:00Z');
        assert.equal(getAmsterdamMonthDay(afterEnd), '01-02');
        assert.deepEqual(resolveScheduledSeasonalEffects(afterEnd).map((e) => e.id), []);
    });

    void it('berekent isBirthdayTodayInAmsterdam exact op Amsterdam-middernacht (CET en CEST)', () => {
        // 15 juni 00:00:00 CEST = 14 juni 22:00:00 UTC
        assert.equal(isBirthdayTodayInAmsterdam('2001-06-15', new Date('2026-06-14T21:59:59Z')), false);
        assert.equal(isBirthdayTodayInAmsterdam('2001-06-15', new Date('2026-06-14T22:00:00Z')), true);
        assert.equal(isBirthdayTodayInAmsterdam('2001-06-15', new Date('2026-06-15T21:59:59Z')), true);
        assert.equal(isBirthdayTodayInAmsterdam('2001-06-15', new Date('2026-06-15T22:00:00Z')), false);

        // 31 dec 00:00:00 CET = 30 dec 23:00:00 UTC
        assert.equal(isBirthdayTodayInAmsterdam('2000-12-31', new Date('2026-12-30T22:59:59Z')), false);
        assert.equal(isBirthdayTodayInAmsterdam('2000-12-31', new Date('2026-12-30T23:00:00Z')), true);
    });

    void it('handelt 28 feb en 29 feb in schrikkeljaren en niet-schrikkeljaren correct af', () => {
        // Geboren op 29 feb: in schrikkeljaar 2028 alleen op 29 feb jarig
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-29', new Date('2028-02-28T12:00:00Z')), false);
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-29', new Date('2028-02-29T12:00:00Z')), true);
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-29', new Date('2028-03-01T12:00:00Z')), false);

        // Geboren op 29 feb: in niet-schrikkeljaar 2026 op 28 feb jarig
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-29', new Date('2026-02-28T12:00:00Z')), true);
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-29', new Date('2026-03-01T12:00:00Z')), false);

        // Geboren op 28 feb: ook in schrikkeljaar alleen op 28 feb jarig
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-28', new Date('2028-02-28T12:00:00Z')), true);
        assert.equal(isBirthdayTodayInAmsterdam('2000-02-28', new Date('2028-02-29T12:00:00Z')), false);
    });

    void it('weigert ongeldige datums en placeholders in isBirthdayTodayInAmsterdam', () => {
        const refDate = new Date('2026-01-01T12:00:00Z');
        assert.equal(isBirthdayTodayInAmsterdam(null, refDate), false);
        assert.equal(isBirthdayTodayInAmsterdam(undefined, refDate), false);
        assert.equal(isBirthdayTodayInAmsterdam('', refDate), false);
        assert.equal(isBirthdayTodayInAmsterdam('0001-01-01', refDate), false);
        assert.equal(isBirthdayTodayInAmsterdam('2024-02-30', new Date('2026-03-01T12:00:00Z')), false);
    });
});

void describe('seasonal-effects preview-, FocusMode-, combinatie- en voorkeursregels', () => {
    const regularDay = new Date('2026-06-15T12:00:00Z');
    const newYearsEve = new Date('2026-12-31T15:00:00Z');

    void it('valideert en serialiseert meerdere preview-IDs strikt tegen geregistreerde effecten', () => {
        assert.deepEqual(parsePreviewEffectIds('new-year'), ['new-year']);
        assert.deepEqual(parsePreviewEffectIds('birthday,new-year,birthday,unknown'), ['new-year', 'birthday']);
        assert.deepEqual(parsePreviewEffectIds('unknown-effect'), []);
        assert.deepEqual(parsePreviewEffectIds(''), []);
        assert.deepEqual(parsePreviewEffectIds(null), []);
        assert.equal(serializePreviewEffectIds(['birthday', 'new-year', 'birthday']), 'new-year,birthday');
        assert.equal(serializePreviewEffectIds([]), null);
    });

    void it('houdt effect en bezoekers-uitknop uit op reguliere dagen zonder preview', () => {
        const state = resolveSeasonalEffectState({
            date: regularDay,
            isBirthdayToday: false,
            previewEffectIds: [],
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.deepEqual(state.scheduledEffects, []);
        assert.deepEqual(state.candidateEffects, []);
        assert.deepEqual(state.activeEffects, []);
        assert.equal(state.isPreviewActive, false);
        assert.equal(state.canShowVisitorToggle, false);
        assert.equal(state.shouldShowBirthdayToast, false);
    });

    void it('activeert meerdere previews tegelijk buiten Oud & Nieuw en toont bezoekers-uitknop 1-op-1', () => {
        const state = resolveSeasonalEffectState({
            date: regularDay,
            isBirthdayToday: false,
            previewEffectIds: ['new-year', 'birthday'],
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.deepEqual(state.scheduledEffects, []);
        assert.deepEqual(state.activeEffects.map((e) => e.id), ['new-year', 'birthday']);
        assert.equal(state.isPreviewActive, true);
        assert.equal(state.canShowVisitorToggle, true);
        assert.equal(state.shouldShowBirthdayToast, true);
    });

    void it('toont Oud & Nieuw en Verjaardag tegelijk op 31 december voor een jarig lid', () => {
        const state = resolveSeasonalEffectState({
            date: newYearsEve,
            isBirthdayToday: true,
            previewEffectIds: [],
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.deepEqual(state.scheduledEffects.map((e) => e.id), ['new-year', 'birthday']);
        assert.deepEqual(state.activeEffects.map((e) => e.id), ['new-year', 'birthday']);
        assert.equal(formatSeasonalEffectsLabel(state.candidateEffects), 'Oud & Nieuw & Verjaardag');
        assert.equal(state.canShowVisitorToggle, true);
        assert.equal(state.shouldShowBirthdayToast, true);
    });

    void it('schakelt effect, uitknop en verjaardagstoast automatisch uit bij FocusMode (ook met preview)', () => {
        const state = resolveSeasonalEffectState({
            date: newYearsEve,
            isBirthdayToday: true,
            previewEffectIds: ['birthday'],
            isFocusMode: true,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.deepEqual(state.candidateEffects.map((e) => e.id), ['new-year', 'birthday']);
        assert.deepEqual(state.activeEffects, []);
        assert.equal(state.canShowVisitorToggle, false);
        assert.equal(state.shouldShowBirthdayToast, false);
    });

    void it('zet canvas-animatie uit bij prefers-reduced-motion maar behoudt de felicitatie-toast', () => {
        const state = resolveSeasonalEffectState({
            date: regularDay,
            isBirthdayToday: true,
            previewEffectIds: [],
            isFocusMode: false,
            isReducedMotion: true,
            isVisitorDisabled: false,
        });

        assert.deepEqual(state.activeEffects, []);
        assert.equal(state.canShowVisitorToggle, false);
        assert.equal(state.shouldShowBirthdayToast, true);
    });

    void it('pauzeert effect bij bezoekers-voorkeur maar houdt uitknop zichtbaar om weer aan te zetten', () => {
        const state = resolveSeasonalEffectState({
            date: newYearsEve,
            isBirthdayToday: false,
            previewEffectIds: [],
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: true,
        });

        assert.deepEqual(state.candidateEffects.map((e) => e.id), ['new-year']);
        assert.deepEqual(state.activeEffects, []);
        assert.equal(state.canShowVisitorToggle, true);
    });
});
