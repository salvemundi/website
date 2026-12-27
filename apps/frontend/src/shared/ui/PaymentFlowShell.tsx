'use client';

import type { ReactNode } from 'react';
import { Container, Stack, type MantineSize } from '@mantine/core';
import BackButton from '@/components/ui/BackButton';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { FocusModeScope } from '@/components/providers/FocusModeProvider';

export interface PaymentFlowShellProps {
    children: ReactNode;
    size?: MantineSize | (string & {}) | number;
    backHref?: string;
    backLabel?: string;
    py?: MantineSize | (string & {}) | number;
    noContainer?: boolean;
}

export function PaymentFlowShell({
    children,
    size = 'sm',
    backHref,
    backLabel,
    py = 'xl',
    noContainer = false,
}: PaymentFlowShellProps) {
    return (
        <FocusModeScope>
            <PublicPageShell>
                {noContainer ? (
                    children
                ) : (
                    <Container size={size} py={py}>
                        <Stack gap="lg">
                            {backHref && backLabel ? (
                                <BackButton href={backHref} label={backLabel} w="fit-content" />
                            ) : null}
                            {children}
                        </Stack>
                    </Container>
                )}
            </PublicPageShell>
        </FocusModeScope>
    );
}
