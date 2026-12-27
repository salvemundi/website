'use client';

import { Sparkles } from 'lucide-react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { useSeasonalEffects } from '@/components/providers/SeasonalEffectsProvider';

export function SeasonalEffectsToggle() {
    const {
        candidateEffect,
        isVisitorDisabled,
        canShowVisitorToggle,
        toggleVisitorDisabled,
    } = useSeasonalEffects();

    if (!canShowVisitorToggle || !candidateEffect) {
        return null;
    }

    const isEnabled = !isVisitorDisabled;
    const label = isEnabled
        ? `${candidateEffect.label}-effect uitzetten`
        : `${candidateEffect.label}-effect aanzetten`;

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
