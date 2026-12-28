'use client';

import { Sparkles } from 'lucide-react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { useSeasonalEffects } from '@/components/providers/SeasonalEffectsProvider';
import { formatSeasonalEffectsLabel } from '@/shared/lib/seasonal-effects';

export function SeasonalEffectsToggle() {
    const {
        candidateEffects,
        isVisitorDisabled,
        canShowVisitorToggle,
        toggleVisitorDisabled,
    } = useSeasonalEffects();

    if (!canShowVisitorToggle || candidateEffects.length === 0) {
        return null;
    }

    const isEnabled = !isVisitorDisabled;
    const effectLabel = formatSeasonalEffectsLabel(candidateEffects);
    const label = isEnabled
        ? `${effectLabel}-effect uitzetten`
        : `${effectLabel}-effect aanzetten`;

    return (
        <Tooltip label={label} withArrow>
            <ActionIcon
                size="lg"
                variant={isEnabled ? 'light' : 'subtle'}
                color={isEnabled ? 'accent' : 'brand'}
                onClick={toggleVisitorDisabled}
                aria-label={label}
                aria-pressed={isEnabled}
                style={{ opacity: isEnabled ? 1 : 0.6 }}
            >
                <Sparkles size={20} aria-hidden="true" />
            </ActionIcon>
        </Tooltip>
    );
}
