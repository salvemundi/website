import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    resolveActivitySignupCount,
    type ActivitySignupCountStats,
} from './public-conversion.utils';

void describe('resolveActivitySignupCount stale cache safety', () => {
    void it('returns 0 without crashing when cached stats omit tripSignupCounts, pubCrawlTicketCounts, or eventSignupCounts', () => {
        const staleStats: ActivitySignupCountStats = {};

        assert.equal(resolveActivitySignupCount('trip-5', staleStats), 0);
        assert.equal(resolveActivitySignupCount('kroeg-12', staleStats), 0);
        assert.equal(resolveActivitySignupCount(42, staleStats), 0);
        assert.equal(resolveActivitySignupCount('trip-5', null), 0);
        assert.equal(resolveActivitySignupCount('kroeg-12', undefined), 0);
    });

    void it('returns valid numeric counts when stats records are present', () => {
        const stats: ActivitySignupCountStats = {
            eventSignupCounts: { 42: 18 },
            pubCrawlTicketCounts: { 12: 75 },
            tripSignupCounts: { 5: 34 },
        };

        assert.equal(resolveActivitySignupCount(42, stats), 18);
        assert.equal(resolveActivitySignupCount('kroeg-12', stats), 75);
        assert.equal(resolveActivitySignupCount('trip-5', stats), 34);
        assert.equal(resolveActivitySignupCount(99, stats, 7), 7);
    });
});
