import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    getAmsterdamMonthDay,
    parsePreviewEffectId,
    resolveScheduledSeasonalEffect,
    resolveSeasonalEffectState,
} from './seasonal-effects';

void describe('seasonal-effects Europe/Amsterdam datumlogica', () => {
    void it('activeert Oud & Nieuw exact vanaf 31 dec 00:00 CET t/m 1 jan 23:59:59 CET', () => {
        // 30 dec 23:59:59 CET = 30 dec 22:59:59 UTC
        const beforeStart = new Date('2026-12-30T22:59:59Z');
        assert.equal(getAmsterdamMonthDay(beforeStart), '12-30');
        assert.equal(resolveScheduledSeasonalEffect(beforeStart), null);

        // 31 dec 00:00:00 CET = 30 dec 23:00:00 UTC
        const exactStart = new Date('2026-12-30T23:00:00Z');
        assert.equal(getAmsterdamMonthDay(exactStart), '12-31');
        assert.equal(resolveScheduledSeasonalEffect(exactStart)?.id, 'new-year');

        // 1 jan 00:00:00 CET = 31 dec 23:00:00 UTC
        const midnightNewYear = new Date('2026-12-31T23:00:00Z');
        assert.equal(getAmsterdamMonthDay(midnightNewYear), '01-01');
        assert.equal(resolveScheduledSeasonalEffect(midnightNewYear)?.id, 'new-year');

        // 1 jan 23:59:59 CET = 1 jan 22:59:59 UTC
        const endOfNewYear = new Date('2027-01-01T22:59:59Z');
        assert.equal(getAmsterdamMonthDay(endOfNewYear), '01-01');
        assert.equal(resolveScheduledSeasonalEffect(endOfNewYear)?.id, 'new-year');

        // 2 jan 00:00:00 CET = 1 jan 23:00:00 UTC
        const afterEnd = new Date('2027-01-01T23:00:00Z');
        assert.equal(getAmsterdamMonthDay(afterEnd), '01-02');
        assert.equal(resolveScheduledSeasonalEffect(afterEnd), null);
    });
});

void describe('seasonal-effects preview-, FocusMode- en voorkeursregels', () => {
    const regularDay = new Date('2026-06-15T12:00:00Z');
    const newYearsEve = new Date('2026-12-31T15:00:00Z');

    void it('valideert preview-IDs strikt tegen geregistreerde effecten', () => {
        assert.equal(parsePreviewEffectId('new-year'), 'new-year');
        assert.equal(parsePreviewEffectId('unknown-effect'), null);
        assert.equal(parsePreviewEffectId(''), null);
        assert.equal(parsePreviewEffectId(null), null);
    });

    void it('houdt effect en bezoekers-uitknop uit op reguliere dagen zonder preview', () => {
        const state = resolveSeasonalEffectState({
            date: regularDay,
            previewEffectId: null,
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.equal(state.scheduledEffect, null);
        assert.equal(state.candidateEffect, null);
        assert.equal(state.activeEffect, null);
        assert.equal(state.isPreviewActive, false);
        assert.equal(state.canShowVisitorToggle, false);
    });

    void it('activeert preview buiten Oud & Nieuw en toont bezoekers-uitknop 1-op-1', () => {
        const state = resolveSeasonalEffectState({
            date: regularDay,
            previewEffectId: 'new-year',
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.equal(state.scheduledEffect, null);
        assert.equal(state.activeEffect?.id, 'new-year');
        assert.equal(state.isPreviewActive, true);
        assert.equal(state.canShowVisitorToggle, true);
    });

    void it('schakelt effect en uitknop automatisch uit bij FocusMode (ook met preview)', () => {
        const state = resolveSeasonalEffectState({
            date: newYearsEve,
            previewEffectId: 'new-year',
            isFocusMode: true,
            isReducedMotion: false,
            isVisitorDisabled: false,
        });

        assert.equal(state.candidateEffect?.id, 'new-year');
        assert.equal(state.activeEffect, null);
        assert.equal(state.canShowVisitorToggle, false);
    });

    void it('respecteert prefers-reduced-motion volledig', () => {
        const state = resolveSeasonalEffectState({
            date: newYearsEve,
            previewEffectId: null,
            isFocusMode: false,
            isReducedMotion: true,
            isVisitorDisabled: false,
        });

        assert.equal(state.activeEffect, null);
        assert.equal(state.canShowVisitorToggle, false);
    });

    void it('pauzeert effect bij bezoekers-voorkeur maar houdt uitknop zichtbaar om weer aan te zetten', () => {
        const state = resolveSeasonalEffectState({
            date: newYearsEve,
            previewEffectId: null,
            isFocusMode: false,
            isReducedMotion: false,
            isVisitorDisabled: true,
        });

        assert.equal(state.candidateEffect?.id, 'new-year');
        assert.equal(state.activeEffect, null);
        assert.equal(state.canShowVisitorToggle, true);
    });
});
