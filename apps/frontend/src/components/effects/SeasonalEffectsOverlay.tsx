'use client';

import { useEffect, useRef } from 'react';
import { useComputedColorScheme } from '@mantine/core';
import type { SeasonalEffectId } from '@/shared/lib/seasonal-effects';
import {
    createNewYearFireworksRenderer,
    type SeasonalCanvasRenderer,
    type SeasonalColorScheme,
} from './renderers/new-year-fireworks';

type RendererFactory = (getColorScheme: () => SeasonalColorScheme) => SeasonalCanvasRenderer;

const RENDERER_REGISTRY = new Map<SeasonalEffectId, RendererFactory>([
    ['new-year', createNewYearFireworksRenderer],
]);

const MAX_DPR = 2;
const MAX_DELTA_SECONDS = 0.05;

interface SeasonalEffectsOverlayProps {
    effectId: SeasonalEffectId;
}

export default function SeasonalEffectsOverlay({ effectId }: SeasonalEffectsOverlayProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const computedColorScheme = useComputedColorScheme('dark', { getInitialValueInEffect: true });
    const colorSchemeRef = useRef<SeasonalColorScheme>(computedColorScheme === 'light' ? 'light' : 'dark');

    useEffect(() => {
        colorSchemeRef.current = computedColorScheme === 'light' ? 'light' : 'dark';
    }, [computedColorScheme]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const factory = RENDERER_REGISTRY.get(effectId);
        if (!factory) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const renderer = factory(() => colorSchemeRef.current);
        let rafId: number | null = null;
        let lastFrameTime = 0;

        const syncSize = () => {
            const width = window.innerWidth;
            const height = window.innerHeight;
            const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            renderer.resize(width, height);
        };

        const clearAndReset = () => {
            renderer.reset();
            ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        };

        const stopLoop = () => {
            if (rafId !== null) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }
        };

        const tick = (timestamp: number) => {
            if (document.hidden) {
                stopLoop();
                return;
            }

            if (lastFrameTime === 0) {
                lastFrameTime = timestamp;
            }

            const deltaSeconds = Math.min(Math.max((timestamp - lastFrameTime) / 1000, 0), MAX_DELTA_SECONDS);
            lastFrameTime = timestamp;

            renderer.update(deltaSeconds);
            renderer.draw(ctx);

            rafId = window.requestAnimationFrame(tick);
        };

        const startLoop = () => {
            if (document.hidden || rafId !== null) return;
            lastFrameTime = 0;
            rafId = window.requestAnimationFrame(tick);
        };

        const handleVisibilityChange = () => {
            if (document.hidden) {
                stopLoop();
                clearAndReset();
            } else {
                syncSize();
                clearAndReset();
                startLoop();
            }
        };

        syncSize();
        startLoop();

        window.addEventListener('resize', syncSize);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            stopLoop();
            window.removeEventListener('resize', syncSize);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            clearAndReset();
        };
    }, [effectId]);

    return (
        <canvas
            ref={canvasRef}
            aria-hidden="true"
            style={{
                position: 'fixed',
                inset: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
                zIndex: 80,
            }}
        />
    );
}
