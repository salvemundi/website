import { isValidCalendarIsoDate } from '@salvemundi/validations';
import { toLocalISOString } from '@/lib/utils/date-utils';

export type SeasonalEffectId = 'new-year' | 'birthday';

export interface SeasonalEffectMatchContext {
    readonly monthDay: string;
    readonly isBirthdayToday: boolean;
}

export interface SeasonalEffectDefinition {
    readonly id: SeasonalEffectId;
    readonly label: string;
    readonly description: string;
    readonly dateRangeLabel: string;
    readonly matches: (context: SeasonalEffectMatchContext) => boolean;
}

export const SEASONAL_EFFECT_STORAGE_KEYS = {
    disabled: 'samu:seasonal-effects:disabled',
    preview: 'samu:seasonal-effects:preview',
    birthdayToastSeen: 'samu:seasonal-effects:birthday-toast',
} as const;

export const SEASONAL_EFFECTS: readonly SeasonalEffectDefinition[] = [
    {
        id: 'new-year',
        label: 'Oud & Nieuw',
        description: 'Subtiel vuurwerk op de achtergrond tijdens Oudjaarsdag en Nieuwjaarsdag.',
        dateRangeLabel: '31 december t/m 1 januari (Europe/Amsterdam)',
        matches: ({ monthDay }) => monthDay === '12-31' || monthDay === '01-01',
    },
    {
        id: 'birthday',
        label: 'Verjaardag',
        description: 'Feestelijke confetti en een eenmalige felicitatie voor jarige leden.',
        dateRangeLabel: 'Op je verjaardag (Europe/Amsterdam)',
        matches: ({ isBirthdayToday }) => isBirthdayToday,
    },
];

export function isLeapYear(year: number): boolean {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getAmsterdamIsoDate(date: Date = new Date()): string | null {
    const isoDate = toLocalISOString(date, false);
    if (!isoDate || isoDate.length < 10) {
        return null;
    }
    return isoDate.slice(0, 10);
}

export function getAmsterdamMonthDay(date: Date = new Date()): string | null {
    const isoDate = getAmsterdamIsoDate(date);
    if (!isoDate) {
        return null;
    }
    return isoDate.slice(5, 10);
}

export function isBirthdayTodayInAmsterdam(
    dateOfBirth: string | Date | null | undefined,
    date: Date = new Date()
): boolean {
    if (!dateOfBirth) return false;

    let dobIso: string | null = null;
    if (typeof dateOfBirth === 'string') {
        const trimmed = dateOfBirth.trim();
        const prefixMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
        dobIso = prefixMatch ? prefixMatch[1] : toLocalISOString(trimmed, false);
    } else {
        dobIso = toLocalISOString(dateOfBirth, false);
    }

    if (!dobIso || dobIso.startsWith('0001') || !isValidCalendarIsoDate(dobIso)) {
        return false;
    }

    const todayIso = getAmsterdamIsoDate(date);
    if (!todayIso) {
        return false;
    }

    const dobMonthDay = dobIso.slice(5, 10);
    const todayYear = Number(todayIso.slice(0, 4));
    const todayMonthDay = todayIso.slice(5, 10);

    if (dobMonthDay === todayMonthDay) {
        return true;
    }

    return dobMonthDay === '02-29' && !isLeapYear(todayYear) && todayMonthDay === '02-28';
}

export function getSeasonalEffectById(id: string | null | undefined): SeasonalEffectDefinition | null {
    if (!id) return null;
    return SEASONAL_EFFECTS.find((effect) => effect.id === id) ?? null;
}

export function parsePreviewEffectIds(raw: string | null | undefined): SeasonalEffectId[] {
    if (!raw) return [];
    const parsedSet = new Set<SeasonalEffectId>();
    for (const part of raw.split(',')) {
        const effect = getSeasonalEffectById(part.trim());
        if (effect) {
            parsedSet.add(effect.id);
        }
    }
    return SEASONAL_EFFECTS
        .filter((effect) => parsedSet.has(effect.id))
        .map((effect) => effect.id);
}

export function serializePreviewEffectIds(ids: readonly SeasonalEffectId[]): string | null {
    const validSet = new Set<SeasonalEffectId>();
    for (const id of ids) {
        const effect = getSeasonalEffectById(id);
        if (effect) {
            validSet.add(effect.id);
        }
    }
    const ordered = SEASONAL_EFFECTS
        .filter((effect) => validSet.has(effect.id))
        .map((effect) => effect.id);
    return ordered.length > 0 ? ordered.join(',') : null;
}

export function resolveScheduledSeasonalEffects(
    date: Date = new Date(),
    isBirthdayToday: boolean = false
): readonly SeasonalEffectDefinition[] {
    const monthDay = getAmsterdamMonthDay(date);
    if (!monthDay) return [];
    const context: SeasonalEffectMatchContext = { monthDay, isBirthdayToday };
    return SEASONAL_EFFECTS.filter((effect) => effect.matches(context));
}

export function formatSeasonalEffectsLabel(effects: readonly SeasonalEffectDefinition[]): string {
    return effects.map((effect) => effect.label).join(' & ');
}

export interface SeasonalEffectResolutionInput {
    date?: Date;
    isBirthdayToday?: boolean;
    previewEffectIds: readonly SeasonalEffectId[];
    isFocusMode: boolean;
    isReducedMotion: boolean;
    isVisitorDisabled: boolean;
}

export interface SeasonalEffectResolution {
    readonly scheduledEffects: readonly SeasonalEffectDefinition[];
    readonly candidateEffects: readonly SeasonalEffectDefinition[];
    readonly activeEffects: readonly SeasonalEffectDefinition[];
    readonly isPreviewActive: boolean;
    readonly canShowVisitorToggle: boolean;
    readonly shouldShowBirthdayToast: boolean;
}

export function resolveSeasonalEffectState(
    input: SeasonalEffectResolutionInput
): SeasonalEffectResolution {
    const isBirthdayToday = Boolean(input.isBirthdayToday);
    const scheduledEffects = resolveScheduledSeasonalEffects(input.date, isBirthdayToday);
    const previewEffects = input.previewEffectIds
        .map((id) => getSeasonalEffectById(id))
        .filter((effect): effect is SeasonalEffectDefinition => effect !== null);
    const isPreviewActive = previewEffects.length > 0;

    const candidateIds = new Set<SeasonalEffectId>(scheduledEffects.map((effect) => effect.id));
    for (const previewEffect of previewEffects) {
        candidateIds.add(previewEffect.id);
    }

    const candidateEffects = SEASONAL_EFFECTS.filter((effect) => candidateIds.has(effect.id));
    const isSuppressedByEnvironment = input.isFocusMode || input.isReducedMotion;
    const canShowVisitorToggle = candidateEffects.length > 0 && !isSuppressedByEnvironment;
    const activeEffects = canShowVisitorToggle && !input.isVisitorDisabled ? candidateEffects : [];
    const hasBirthdayPreview = previewEffects.some((effect) => effect.id === 'birthday');
    const shouldShowBirthdayToast =
        (isBirthdayToday || hasBirthdayPreview) && !input.isFocusMode;

    return {
        scheduledEffects,
        candidateEffects,
        activeEffects,
        isPreviewActive,
        canShowVisitorToggle,
        shouldShowBirthdayToast,
    };
}
