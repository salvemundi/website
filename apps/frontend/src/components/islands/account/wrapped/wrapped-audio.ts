'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Achtergrondmuziek van Samu Wrapped (staat in apps/frontend/public). */
const MUSIC_SRC = '/audio/wrapped/silent-weave.mp3';
const MUSIC_VOLUME = 0.45;
const MUSIC_FADE_MS = 1200;
const MASTER_VOLUME = 0.6;
const STORAGE_KEY = 'samu-wrapped-muted';

export type WrappedSfx = 'intro' | 'whoosh' | 'whoosh-back' | 'pop' | 'correct' | 'wrong' | 'finale' | 'click';

/**
 * Geluidseffecten worden live gemaakt met de Web Audio API: geen extra bestanden om te laden,
 * en alles is een paar honderd milliseconden lang. Eén gedeelde instantie, zodat slides
 * (bijv. de quiz) geluid kunnen afspelen zonder props door te geven.
 */
class WrappedSound {
    private ctx: AudioContext | null = null;
    private master: GainNode | null = null;
    private noise: AudioBuffer | null = null;
    private mutedState = false;

    get muted() {
        return this.mutedState;
    }

    /** Dempt ook effecten die al ingepland of bezig zijn, via het hoofdvolume. */
    set muted(value: boolean) {
        this.mutedState = value;
        if (this.ctx && this.master) this.master.gain.setValueAtTime(value ? 0 : MASTER_VOLUME, this.ctx.currentTime);
    }

    /** Moet binnen een gebruikersactie (tik/toets) worden aangeroepen, anders blijft de audio geblokkeerd. */
    async unlock(): Promise<boolean> {
        if (typeof window === 'undefined') return false;
        if (!this.ctx) {
            // Oudere Safari-versies kennen alleen webkitAudioContext
            const g = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
            const Ctor = typeof g.AudioContext === 'function' ? g.AudioContext : g.webkitAudioContext;
            if (!Ctor) return false;
            this.ctx = new Ctor();
            this.master = this.ctx.createGain();
            this.master.gain.value = this.mutedState ? 0 : MASTER_VOLUME;
            this.master.connect(this.ctx.destination);
        }
        const ctx = this.ctx;
        if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
        return ctx.state === 'running';
    }

    close() {
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null;
        this.master = null;
        this.noise = null;
    }

    play(name: WrappedSfx, delayMs = 0) {
        const ctx = this.ctx;
        const out = this.master;
        if (this.muted || !ctx || !out || ctx.state !== 'running') return;
        const t = ctx.currentTime + delayMs / 1000;
        const tone = (at: number, type: OscillatorType, freq: number, peak: number, length: number, endFreq?: number) =>
            this.tone(ctx, out, at, type, freq, peak, length, endFreq);
        const whoosh = (at: number, from: number, to: number, length?: number) => this.whoosh(ctx, out, at, from, to, length);
        switch (name) {
            case 'whoosh': return whoosh(t, 500, 2600);
            case 'whoosh-back': return whoosh(t, 2600, 500);
            case 'pop': return tone(t, 'sine', 880, 0.12, 0.09, 320);
            case 'click': return tone(t, 'triangle', 1400, 0.08, 0.04, 900);
            case 'correct':
                tone(t, 'triangle', 659.25, 0.2, 0.18);
                tone(t + 0.11, 'triangle', 987.77, 0.2, 0.32);
                return;
            case 'wrong':
                tone(t, 'sawtooth', 233.08, 0.07, 0.16);
                tone(t + 0.13, 'sawtooth', 174.61, 0.07, 0.3);
                return;
            case 'intro':
                whoosh(t, 300, 1800, 0.6);
                [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(t + 0.35 + i * 0.07, 'sine', f, 0.12, 0.9));
                return;
            case 'finale':
                [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(t + i * 0.08, 'triangle', f, 0.14, 0.5 + i * 0.08));
                return;
        }
    }

    /** Korte toon met snelle aanzet en uitsterven; optioneel glijdend naar `endFreq`. */
    private tone(ctx: AudioContext, out: AudioNode, t: number, type: OscillatorType, freq: number, peak: number, length: number, endFreq?: number) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(peak, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
        osc.connect(gain).connect(out);
        osc.start(t);
        osc.stop(t + length + 0.05);
    }

    /** Ruis door een meeschuivend bandfilter: het "zwiep" van de kleurveeg. */
    private whoosh(ctx: AudioContext, out: AudioNode, t: number, from: number, to: number, length = 0.42) {
        if (!this.noise) {
            const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
            buffer.copyToChannel(Float32Array.from({ length: ctx.sampleRate }, () => Math.random() * 2 - 1), 0);
            this.noise = buffer;
        }
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.2;
        filter.frequency.setValueAtTime(from, t);
        filter.frequency.exponentialRampToValueAtTime(to, t + length);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.22, t + length * 0.4);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
        src.connect(filter).connect(gain).connect(out);
        src.start(t);
        src.stop(t + length + 0.05);
    }
}

export const wrappedSound = new WrappedSound();

/** Speelt een geluidseffect af (doet niets zolang het geluid uit staat of nog niet is vrijgegeven). */
export function playWrappedSfx(name: WrappedSfx, delayMs = 0) {
    wrappedSound.play(name, delayMs);
}

function readMuted(): boolean {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

export function clampAudioVolume(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

export function computeFadeVolume(
    start: number,
    target: number,
    elapsedMs: number,
    durationMs = MUSIC_FADE_MS
): number {
    const safeStart = clampAudioVolume(start);
    const safeTarget = clampAudioVolume(target);
    const p = durationMs <= 0 ? 1 : Math.min(1, Math.max(0, elapsedMs / durationMs));
    return clampAudioVolume(safeStart + (safeTarget - safeStart) * p);
}

/**
 * Achtergrondmuziek + geluidseffecten voor Samu Wrapped.
 * Browsers staan geluid pas toe na een gebruikersactie: we proberen direct te starten
 * (werkt vaak na de klik vanaf het profiel) en anders bij de eerste tik of toets.
 */
export function useWrappedAudio() {
    const [muted, setMuted] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const mutedRef = useRef(false);
    const fadeRef = useRef<number | null>(null);

    const fadeTo = useCallback((target: number) => {
        const audio = audioRef.current;
        if (!audio) return;
        if (fadeRef.current !== null) cancelAnimationFrame(fadeRef.current);
        const start = clampAudioVolume(audio.volume);
        const clampedTarget = clampAudioVolume(target);
        const began = performance.now();
        const step = (now: number) => {
            const elapsedMs = now - began;
            const p = Math.min(1, Math.max(0, elapsedMs / MUSIC_FADE_MS));
            audio.volume = computeFadeVolume(start, clampedTarget, elapsedMs, MUSIC_FADE_MS);
            fadeRef.current = p < 1 ? requestAnimationFrame(step) : null;
        };
        fadeRef.current = requestAnimationFrame(step);
    }, []);

    const startMusic = useCallback(() => {
        const audio = audioRef.current;
        if (!audio || mutedRef.current || document.hidden) return;
        if (!audio.paused) return;
        audio.volume = 0;
        audio.play().then(() => fadeTo(MUSIC_VOLUME)).catch(() => undefined);
    }, [fadeTo]);

    // Muziek klaarzetten en, als de browser het toestaat, meteen starten
    useEffect(() => {
        const initialMuted = readMuted();
        mutedRef.current = initialMuted;
        wrappedSound.muted = initialMuted;
        setMuted(initialMuted);

        const audio = new Audio(MUSIC_SRC);
        audio.loop = true;
        audio.preload = 'auto';
        audio.volume = 0;
        audioRef.current = audio;
        startMusic();

        const unlock = (e: Event) => {
            void wrappedSound.unlock();
            // Een tik op de geluidsknop zelf regelt de muziek via toggleMuted
            if (e.target instanceof Element && e.target.closest('[data-wrapped-sound]')) return;
            startMusic();
        };
        window.addEventListener('pointerdown', unlock, true);
        window.addEventListener('keydown', unlock, true);

        const onVisibility = () => {
            if (document.hidden) audio.pause();
            else startMusic();
        };
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            window.removeEventListener('pointerdown', unlock, true);
            window.removeEventListener('keydown', unlock, true);
            document.removeEventListener('visibilitychange', onVisibility);
            if (fadeRef.current !== null) cancelAnimationFrame(fadeRef.current);
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            audioRef.current = null;
            wrappedSound.close();
        };
    }, [startMusic]);

    const toggleMuted = useCallback(() => {
        const next = !mutedRef.current;
        mutedRef.current = next;
        wrappedSound.muted = next;
        setMuted(next);
        try {
            window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
        } catch {
            // Opslaan is optioneel (bijv. privémodus)
        }
        const audio = audioRef.current;
        if (!audio) return;
        if (next) {
            // Dempen is direct, zonder uitfaden
            if (fadeRef.current !== null) cancelAnimationFrame(fadeRef.current);
            fadeRef.current = null;
            audio.pause();
        } else {
            void wrappedSound.unlock().then(() => wrappedSound.play('click'));
            startMusic();
        }
    }, [startMusic]);

    return { muted, toggleMuted };
}
