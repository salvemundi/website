'use client';

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import dynamic from 'next/dynamic';
import { Modal, Stack, Text, Title } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { useIsFocusMode } from '@/components/providers/FocusModeProvider';
import { useAuth } from '@/features/auth/providers/auth-provider';
import {
    getAmsterdamIsoDate,
    parsePreviewEffectIds,
    resolveSeasonalEffectState,
    SEASONAL_EFFECT_STORAGE_KEYS,
    serializePreviewEffectIds,
    type SeasonalEffectDefinition,
    type SeasonalEffectId,
} from '@/shared/lib/seasonal-effects';

const SeasonalEffectsOverlay = dynamic(
    () => import('@/components/effects/SeasonalEffectsOverlay'),
    { ssr: false }
);

interface SeasonalEffectsContextValue {
    readonly scheduledEffects: readonly SeasonalEffectDefinition[];
    readonly candidateEffects: readonly SeasonalEffectDefinition[];
    readonly activeEffects: readonly SeasonalEffectDefinition[];
    readonly previewEffectIds: readonly SeasonalEffectId[];
    readonly isPreviewActive: boolean;
    readonly isVisitorDisabled: boolean;
    readonly isReducedMotion: boolean;
    readonly canShowVisitorToggle: boolean;
    readonly setVisitorDisabled: (disabled: boolean) => void;
    readonly toggleVisitorDisabled: () => void;
    readonly togglePreviewEffectId: (effectId: SeasonalEffectId) => void;
    readonly setPreviewEffectIds: (effectIds: readonly SeasonalEffectId[]) => void;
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
    const { user } = useAuth();
    const isBirthdayToday = user?.isBirthdayToday === true;
    const [mounted, setMounted] = useState(false);
    const [now, setNow] = useState<Date>(() => new Date());
    const [isVisitorDisabled, setIsVisitorDisabledState] = useState(false);
    const [previewEffectIds, setPreviewEffectIdsState] = useState<SeasonalEffectId[]>([]);
    const [birthdayGreetingMessage, setBirthdayGreetingMessage] = useState<string | null>(null);
    const previewToastShownRef = useRef(false);

    const syncFromStorage = useCallback(() => {
        setIsVisitorDisabledState(readStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.disabled) === '1');
        setPreviewEffectIdsState(parsePreviewEffectIds(readStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.preview)));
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

    const setPreviewEffectIds = useCallback((effectIds: readonly SeasonalEffectId[]) => {
        const serialized = serializePreviewEffectIds(effectIds);
        const normalized = parsePreviewEffectIds(serialized);
        setPreviewEffectIdsState(normalized);
        writeStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.preview, serialized);
        if (!normalized.includes('birthday')) {
            previewToastShownRef.current = false;
        }
    }, []);

    const togglePreviewEffectId = useCallback((effectId: SeasonalEffectId) => {
        setPreviewEffectIdsState((prev) => {
            const nextInput = prev.includes(effectId)
                ? prev.filter((id) => id !== effectId)
                : [...prev, effectId];
            const serialized = serializePreviewEffectIds(nextInput);
            const normalized = parsePreviewEffectIds(serialized);
            writeStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.preview, serialized);
            if (!normalized.includes('birthday')) {
                previewToastShownRef.current = false;
            }
            return normalized;
        });
    }, []);

    const resolved = useMemo(() => {
        if (!mounted) {
            return {
                scheduledEffects: [],
                candidateEffects: [],
                activeEffects: [],
                isPreviewActive: false,
                canShowVisitorToggle: false,
                shouldShowBirthdayToast: false,
            };
        }

        return resolveSeasonalEffectState({
            date: now,
            isBirthdayToday,
            previewEffectIds,
            isFocusMode,
            isReducedMotion,
            isVisitorDisabled,
        });
    }, [mounted, now, isBirthdayToday, previewEffectIds, isFocusMode, isReducedMotion, isVisitorDisabled]);

    useEffect(() => {
        if (!mounted || !resolved.shouldShowBirthdayToast) {
            return;
        }

        const firstName = user?.first_name?.trim();
        const message = firstName
            ? `Fijne verjaardag, ${firstName}! Namens Salve Mundi een mooie dag gewenst.`
            : 'Fijne verjaardag! Namens Salve Mundi een mooie dag gewenst.';

        if (isBirthdayToday && user.id.length > 0) {
            const todayIso = getAmsterdamIsoDate(now);
            if (!todayIso) return;
            const seenToken = `${user.id}:${todayIso}`;
            if (readStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.birthdayToastSeen) === seenToken) {
                return;
            }
            writeStorageItem(SEASONAL_EFFECT_STORAGE_KEYS.birthdayToastSeen, seenToken);
            setBirthdayGreetingMessage(message);
            return;
        }

        if (previewEffectIds.includes('birthday') && !previewToastShownRef.current) {
            previewToastShownRef.current = true;
            setBirthdayGreetingMessage(message);
        }
    }, [mounted, resolved.shouldShowBirthdayToast, isBirthdayToday, previewEffectIds, user?.id, user?.first_name, now]);

    const handleCloseBirthdayGreeting = useCallback(() => {
        setBirthdayGreetingMessage(null);
    }, []);

    const activeEffectIds = useMemo(
        () => resolved.activeEffects.map((effect) => effect.id),
        [resolved.activeEffects]
    );

    const value = useMemo<SeasonalEffectsContextValue>(
        () => ({
            scheduledEffects: resolved.scheduledEffects,
            candidateEffects: resolved.candidateEffects,
            activeEffects: resolved.activeEffects,
            previewEffectIds,
            isPreviewActive: resolved.isPreviewActive,
            isVisitorDisabled,
            isReducedMotion,
            canShowVisitorToggle: resolved.canShowVisitorToggle,
            setVisitorDisabled,
            toggleVisitorDisabled,
            togglePreviewEffectId,
            setPreviewEffectIds,
        }),
        [
            resolved,
            previewEffectIds,
            isVisitorDisabled,
            isReducedMotion,
            setVisitorDisabled,
            toggleVisitorDisabled,
            togglePreviewEffectId,
            setPreviewEffectIds,
        ]
    );

    return (
        <SeasonalEffectsContext.Provider value={value}>
            {children}
            {activeEffectIds.length > 0 ? (
                <SeasonalEffectsOverlay effectIds={activeEffectIds} />
            ) : null}
            <Modal
                opened={birthdayGreetingMessage !== null && resolved.shouldShowBirthdayToast}
                onClose={handleCloseBirthdayGreeting}
                centered
                size="lg"
                withCloseButton
                closeOnClickOutside={false}
                overlayProps={{ backgroundOpacity: 0.45, blur: 3 }}
                padding="xl"
            >
                <Stack gap="md" align="center" ta="center" py="md">
                    <Title order={2} c="brand">
                        Gefeliciteerd met je verjaardag!
                    </Title>
                    <Text fz="lg">
                        {birthdayGreetingMessage}
                    </Text>
                </Stack>
            </Modal>
        </SeasonalEffectsContext.Provider>
    );
}

export function useSeasonalEffects(): SeasonalEffectsContextValue {
    const context = useContext(SeasonalEffectsContext);
    if (!context) {
        return {
            scheduledEffects: [],
            candidateEffects: [],
            activeEffects: [],
            previewEffectIds: [],
            isPreviewActive: false,
            isVisitorDisabled: false,
            isReducedMotion: false,
            canShowVisitorToggle: false,
            setVisitorDisabled: () => undefined,
            toggleVisitorDisabled: () => undefined,
            togglePreviewEffectId: () => undefined,
            setPreviewEffectIds: () => undefined,
        };
    }
    return context;
}
