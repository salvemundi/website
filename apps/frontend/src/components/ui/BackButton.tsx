'use client';

import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Button, type ButtonProps } from '@mantine/core';
import Link from '@/components/ui/Link';

export interface BackButtonProps {
    href?: string;
    onClick?: () => void;
    label?: ReactNode;
    title?: string;
    size?: ButtonProps['size'];
    variant?: ButtonProps['variant'];
    fullWidth?: boolean;
    mt?: ButtonProps['mt'];
    w?: ButtonProps['w'];
}

export default function BackButton({
    href,
    onClick,
    label = 'Terug',
    title,
    size = 'sm',
    variant = 'subtle',
    fullWidth,
    mt,
    w,
}: BackButtonProps) {
    const iconSize = size === 'lg' ? 18 : 16;

    if (href) {
        return (
            <Button
                component={Link}
                href={href}
                title={title}
                size={size}
                variant={variant}
                fullWidth={fullWidth}
                mt={mt}
                w={w}
                leftSection={<ChevronLeft size={iconSize} />}
            >
                {label}
            </Button>
        );
    }

    return (
        <Button
            type="button"
            title={title}
            size={size}
            variant={variant}
            fullWidth={fullWidth}
            mt={mt}
            w={w}
            onClick={onClick ?? (() => window.history.back())}
            leftSection={<ChevronLeft size={iconSize} />}
        >
            {label}
        </Button>
    );
}
