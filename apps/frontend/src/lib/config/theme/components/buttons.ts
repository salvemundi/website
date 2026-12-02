import type { MantineThemeComponents } from '@mantine/core';

export const buttonComponents = {
    Button: {
        defaultProps: {
            variant: 'filled',
            color: 'brand',
            fw: 700,
        },
        styles: {
            root: {
                lineHeight: 1.35,
            },
            inner: {
                gap: 'var(--mantine-spacing-xs)',
            },
            label: {
                lineHeight: 1.35,
            },
            section: {
                marginInline: 0,
            },
        },
    },
    ActionIcon: {
        defaultProps: {
            variant: 'subtle',
            color: 'brand',
        },
    },
} satisfies MantineThemeComponents;
