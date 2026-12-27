'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from 'react';
import dynamic from 'next/dynamic';
import { useReducedMotion } from '@mantine/hooks';
import { useIsFocusMode } from '@/components/providers/FocusModeProvider';
import {
    parsePreviewEffectId,
    resolveSeasonalEffectState,
    SEASONAL_EFFECT_STORAGE_KEYS,
    type SeasonalEffectDefinition,
    type SeasonalEffectId,
} from '@/shared/lib/seasonal-effects';

const SeasonalEffectsOverlay = dynamic(
    () => import('@/components/effects/SeasonalEffectsOverlay'),
    { ssr: false }
);

interface SeasonalEffectsContextValue {
    readonly scheduledEffect: SeasonalEffectDefinition | null;
    readonly candidateEffect: SeasonalEffectDefinition | null;
    readonly activeEffect: SeasonalEffectDefinition | null;
    readonly previewEffectId: SeasonalEffectId | null;
    readonly isPreviewActive: boolean;
    readonly isVisitorDisabled: boolean;
    readonly isReducedMotion: boolean;
    readonly canShowVisitorToggle: boolean;
    readonly setVisitorDisabled: (disabled: boolean) => void;
    readonly toggleVisitorDisabled: () => void;
    readonly setPreviewEffectId: (effectId: SeasonalEffectId | null) => void;
}

const SeasonalEffectsContext = createContext<SeasonalEffectsContextValue | null>(null);

function readStorageItem(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorageItem(key: string, value: string | null): void {
    try {
        if (value === null) {
            window.localStorage.removeItem(key);
        } else {
            window.localStorage.setItem(key, value);
        }
    } catch {
        // Ignore storage write errors in restricted browser contexts.
    }
}

const CLOCK_REFRESH_INTERVAL_MS = 60_000;

export function SeasonalEffectsProvider({ children }: { children: ReactNode }) {
    const isFocusMode = useIsFocusMode();
    const isReducedMotion = useReducedMotion();
    const [mounted, setMounted] = useState(false);
    const [now, setNow] = useState<Date>(() => new Date());
    const [isVisitorDisabled, setIsVisitorDisabledState] = useState(false);
    const [previewEffectId, setPreviewEffectIdState] = useState<SeasonalEffectId | null>(null);

    const syncFromStorage = useCallback(() => {
        setIsVisitorDisabledState(readStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.disabled) === '1');
        setPreviewEffectIdState(parsePreviewEffectId(readStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.preview)));
    }, []);

    useEffect(() => {
        syncFromStorage();
        setNow(new Date());
        setMounted(true);

        const handleStorage = (event: StorageEvent) => {
            if (
                event.key === null ||
                event.key === SEASONAL_EFFECT_STORAGE_KEYS.disabled ||
                event.key === SEASONAL_EFFECT_STORAGE_KEYS.preview
            ) {
                syncFromStorage();
            }
        };

        const handleVisibilityChange = () => {
            if (!document.hidden) {
                setNow(new Date());
                syncFromStorage();
            }
        };

        const intervalId = window.setInterval(() => {
            if (!document.hidden) {
                setNow(new Date());
            }
        }, CLOCK_REFRESH_INTERVAL_MS);

        window.addEventListener('storage', handleStorage);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.clearInterval(intervalId);
            window.removeEventListener('storage', handleStorage);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [syncFromStorage]);

    const setVisitorDisabled = useCallback((disabled: boolean) => {
        setIsVisitorDisabledState(disabled);
        writeStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.disabled, disabled ? '1' : null);
    }, []);

    const toggleVisitorDisabled = useCallback(() => {
        setIsVisitorDisabledState((prev) => {
            const next = !prev;
            writeStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.disabled, next ? '1' : null);
            return next;
        });
    }, []);

    const setPreviewEffectId = useCallback((effectId: SeasonalEffectId | null) => {
        setPreviewEffectIdState(effectId);
        writeStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.preview, effectId);
    }, []);

    const resolved = useMemo(() => {
        if (!mounted) {
            return {
                scheduledEffect: null,
                candidateEffect: null,
                activeEffect: null,
                isPreviewActive: false,
                canShowVisitorToggle: false,
            };
        }

        return resolveSeasonalEffectState({
            date: now,
            previewEffectId,
            isFocusMode,
            isReducedMotion,
            isVisitorDisabled,
        });
    }, [mounted, now, previewEffectId, isFocusMode, isReducedMotion, isVisitorDisabled]);

    const value = useMemo<SeasonalEffectsContextValue>(
        () => ({
            ...resolved,
            previewEffectId,
            isVisitorDisabled,
            isReducedMotion,
            setVisitorDisabled,
            toggleVisitorDisabled,
            setPreviewEffectId,
        }),
        [
            resolved,
            previewEffectId,
            isVisitorDisabled,
            isReducedMotion,
            setVisitorDisabled,
            toggleVisitorDisabled,
            setPreviewEffectId,
        ]
    );

    return (
        <SeasonalEffectsContext.Provider value={value}>
            {children}
            {resolved.activeEffect ? (
                <SeasonalEffectsOverlay effectId={resolved.activeEffect.id} />
            ) : null}
        </SeasonalEffectsContext.Provider>
    );
}

export function useSeasonalEffects(): SeasonalEffectsContextValue {
    const context = useContext(SeasonalEffectsContext);
    if (!context) {
        return {
            scheduledEffect: null,
            candidateEffect: null,
            activeEffect: null,
            previewEffectId: null,
            isPreviewActive: false,
            isVisitorDisabled: false,
            isReducedMotion: false,
            canShowVisitorToggle: false,
            setVisitorDisabled: () => undefined,
            toggleVisitorDisabled: () => undefined,
            setPreviewEffectId: () => undefined,
        };
    }
    return context;
}
