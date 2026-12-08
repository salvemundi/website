import { describe, expect, it } from 'bun:test';
import { clampAudioVolume, computeFadeVolume } from '../apps/frontend/src/components/islands/account/wrapped/wrapped-audio';

describe('Wrapped audio volume clamping & fade interpolation', () => {
    it('clamps out-of-range and non-finite volumes to [0, 1]', () => {
        expect(clampAudioVolume(-0.0052875)).toBe(0);
        expect(clampAudioVolume(-10)).toBe(0);
        expect(clampAudioVolume(0)).toBe(0);
        expect(clampAudioVolume(0.45)).toBe(0.45);
        expect(clampAudioVolume(1)).toBe(1);
        expect(clampAudioVolume(1.25)).toBe(1);
        expect(clampAudioVolume(Number.NaN)).toBe(0);
        expect(clampAudioVolume(Number.POSITIVE_INFINITY)).toBe(0);
    });

    it('never produces negative volume when rAF timestamp precedes performance.now()', () => {
        expect(computeFadeVolume(0, 0.45, -14.1, 1200)).toBe(0);
        expect(computeFadeVolume(0.1, 0.45, -25, 1200)).toBe(0.1);
    });

    it('clamps fade progress and target above 1 to [0, 1]', () => {
        expect(computeFadeVolume(0, 0.45, 600, 1200)).toBeCloseTo(0.225, 6);
        expect(computeFadeVolume(0, 0.45, 2400, 1200)).toBe(0.45);
        expect(computeFadeVolume(0.5, 1.5, 1200, 1200)).toBe(1);
        expect(computeFadeVolume(0.45, -0.5, 1200, 1200)).toBe(0);
        expect(computeFadeVolume(0, 0.45, 0, 0)).toBe(0.45);
    });
});
