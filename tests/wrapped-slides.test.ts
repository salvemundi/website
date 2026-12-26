import { describe, expect, it } from 'bun:test';
import {
    buildWrappedSlides,
    formatDuration,
    formatWrappedDate,
    getMembershipKicker,
    getTopPercentSubtitle,
    quizOptions,
    WRAPPED_DISCLAIMERS
} from '../apps/frontend/src/components/islands/account/wrapped/wrapped-slides';
import { type SamuWrappedStats } from '../apps/frontend/src/lib/wrapped/samu-wrapped.types';

describe('Samu Wrapped slide helpers', () => {
    it('formats durations with proper Dutch singular/plural and never "1 seconden"', () => {
        expect(formatDuration(0)).toBe('1 seconde');
        expect(formatDuration(1)).toBe('1 seconde');
        expect(formatDuration(45)).toBe('45 seconden');
        expect(formatDuration(60)).toBe('1 minuut');
        expect(formatDuration(180)).toBe('3 minuten');
        expect(formatDuration(7200)).toBe('2 uur');
    });

    it('safely formats valid and invalid wrapped dates without throwing', () => {
        expect(formatWrappedDate('2026-09-01')).toBe('1 september');
        expect(formatWrappedDate('ongeldig')).toBe('ongeldig');
    });

    it('returns distinct, non-empty topPercent subtitles across percentile brackets and interpolates year for > 50%', () => {
        const brackets = [5, 20, 42, 78].map((pct) => getTopPercentSubtitle(pct, 2026));
        for (const subtitle of brackets) {
            expect(subtitle.trim().length).toBeGreaterThan(0);
        }
        expect(new Set(brackets).size).toBe(4);
        expect(getTopPercentSubtitle(100, 2026)).toContain('2026');
    });

    it('generates 3 sorted distinct quiz options containing the exact answer', () => {
        for (const answer of [3, 4, 5, 10, 25]) {
            const opts = quizOptions(answer);
            expect(opts.length).toBe(3);
            expect(opts).toContain(answer);
            expect(new Set(opts).size).toBe(3);
            expect(opts[0] < opts[1] && opts[1] < opts[2]).toBe(true);
        }
    });

    it('exposes non-empty disclaimers and distinct membership kickers for legacy vs current records', () => {
        expect(WRAPPED_DISCLAIMERS.pubCrawl.trim().length).toBeGreaterThan(0);
        expect(WRAPPED_DISCLAIMERS.trip.trim().length).toBeGreaterThan(0);
        expect(WRAPPED_DISCLAIMERS.olderThanLogging.trim().length).toBeGreaterThan(0);
        expect(getMembershipKicker(true).trim().length).toBeGreaterThan(0);
        expect(getMembershipKicker(false).trim().length).toBeGreaterThan(0);
        expect(getMembershipKicker(true)).not.toBe(getMembershipKicker(false));
    });

    it('includes heatmap slide when attendance dates span multi-day trips/intro even with 0 single activities', () => {
        const stats: SamuWrappedStats = {
            year: 2026,
            firstName: 'Roan',
            activities: {
                total: 0,
                checkedIn: 0,
                photographerCount: 0,
                topCommittee: null,
                busiestMonth: null,
                favoriteWeekday: null,
                longestSignupRun: { count: 0, events: [] },
                fastestSignup: null,
                dates: ['2026-08-24', '2026-08-25', '2026-08-26', '2026-10-17', '2026-10-18']
            },
            samu: {
                events: 20,
                signups: 100,
                participants: 50,
                stickers: 10,
                trips: 2,
                borrelbarClaims: 5,
                introParticipants: 40
            },
            pubCrawls: { total: 0, tickets: 0 },
            stickers: { total: 0, allTime: 0, cities: 0, countries: 0, farthest: null },
            trips: ['Hamburg'],
            merch: { items: 0 },
            borrelbar: { claimed: false },
            intro: { participated: true, isLeader: true, groupName: 'Groepje 5' },
            committees: { names: [], leaderOf: 0 },
            membership: { memberSince: '2024-09-01', daysMember: 800, hadBreak: false, olderThanLogging: false },
            totalSpent: 0,
            topPercent: 15,
            badges: {
                featured: { id: 'persona', emoji: '🌱', title: 'De Rustige Kracht', description: 'Test' },
                isFallback: true,
                others: []
            }
        };

        const slides = buildWrappedSlides(stats);
        const heatmapSlide = slides.find((slide) => slide.id === 'heatmap');
        expect(heatmapSlide).toBeDefined();
        expect(heatmapSlide?.section).toBe('Jouw jaar');
    });
});
