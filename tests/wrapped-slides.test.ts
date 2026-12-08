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

    it('provides positive, fitting topPercent subtitles for all brackets including > 50%', () => {
        expect(getTopPercentSubtitle(5, 2026)).toContain('Absoluut in de top');
        expect(getTopPercentSubtitle(20, 2026)).toContain('actiefste leden');
        expect(getTopPercentSubtitle(42, 2026)).toContain('boven het gemiddelde');
        expect(getTopPercentSubtitle(78, 2026)).toContain('Fijn dat je erbij was');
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

    it('exposes accurate disclaimers for pub crawls, trips and legacy membership logging', () => {
        expect(WRAPPED_DISCLAIMERS.pubCrawl).toBe('Alleen kroegentochten via deze website zijn bekend.');
        expect(WRAPPED_DISCLAIMERS.trip).toBe('Alleen reizen via deze website zijn bekend.');
        expect(WRAPPED_DISCLAIMERS.olderThanLogging).toContain('Ouder dan onze database');
        expect(getMembershipKicker(true)).toBe('Al minstens');
        expect(getMembershipKicker(false)).toBe('Je bent al');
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
