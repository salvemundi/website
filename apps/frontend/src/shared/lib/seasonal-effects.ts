import { toLocalISOString } from '@/lib/utils/date-utils';

export type SeasonalEffectId = 'new-year';

export interface SeasonalEffectDefinition {
    readonly id: SeasonalEffectId;
    readonly label: string;
    readonly description: string;
    readonly dateRangeLabel: string;
    readonly matchesMonthDay: (monthDay: string) => boolean;
}

export const SEASONAL_EFFECT_STORAGE_KEYS = {
    disabled: 'samu:seasonal-effects:disabled',
    preview: 'samu:seasonal-effects:preview',
} as const;

export const SEASONAL_EFFECTS: readonly SeasonalEffectDefinition[] = [
    {
        id: 'new-year',
        label: 'Oud & Nieuw',
        description: 'Subtiel vuurwerk op de achtergrond tijdens Oudjaarsdag en Nieuwjaarsdag.',
        dateRangeLabel: '31 december t/m 1 januari (Europe/Amsterdam)',
        matchesMonthDay: (monthDay) => monthDay === '12-31' || monthDay === '01-01',
    },
];

export function getAmsterdamMonthDay(date: Date = new Date()): string | null {
    const isoDate = toLocalISOString(date, false);
    if (!isoDate || isoDate.length < 10) {
        return null;
    }
    return isoDate.slice(5, 10);
}

export function getSeasonalEffectById(id: string | null | undefined): SeasonalEffectDefinition | null {
    if (!id) return null;
    return SEASONAL_EFFECTS.find((effect) => effect.id === id) ?? null;
}

export function parsePreviewEffectId(raw: string | null | undefined): SeasonalEffectId | null {
    const effect = getSeasonalEffectById(raw);
    return effect ? effect.id : null;
}

export function resolveScheduledSeasonalEffect(date: Date = new Date()): SeasonalEffectDefinition | null {
    const monthDay = getAmsterdamMonthDay(date);
    if (!monthDay) return null;
    return SEASONAL_EFFECTS.find((effect) => effect.matchesMonthDay(monthDay)) ?? null;
}

export interface SeasonalEffectResolutionInput {
    date?: Date;
    previewEffectId: SeasonalEffectId | null;
    isFocusMode: boolean;
    isReducedMotion: boolean;
    isVisitorDisabled: boolean;
}

export interface SeasonalEffectResolution {
    readonly scheduledEffect: SeasonalEffectDefinition | null;
    readonly candidateEffect: SeasonalEffectDefinition | null;
    readonly activeEffect: SeasonalEffectDefinition | null;
    readonly isPreviewActive: boolean;
    readonly canShowVisitorToggle: boolean;
}

export function resolveSeasonalEffectState(
    input: SeasonalEffectResolutionInput
): SeasonalEffectResolution {
    const scheduledEffect = resolveScheduledSeasonalEffect(input.date);
    const previewEffect = getSeasonalEffectById(input.previewEffectId);
    const candidateEffect = previewEffect ?? scheduledEffect;
    const isPreviewActive = previewEffect !== null;
    const isSuppressedByEnvironment = input.isFocusMode || input.isReducedMotion;
    const canShowVisitorToggle = candidateEffect !== null && !isSuppressedByEnvironment;
    const activeEffect = canShowVisitorToggle && !input.isVisitorDisabled ? candidateEffect : null;

    return {
        scheduledEffect,
        candidateEffect,
        activeEffect,
        isPreviewActive,
        canShowVisitorToggle,
    };
}
