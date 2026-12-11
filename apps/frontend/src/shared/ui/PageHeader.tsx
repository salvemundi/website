import type { ReactNode } from 'react';
import { Box, Group, Stack, Text, Title } from '@mantine/core';
import BackButton from '@/components/ui/BackButton';

export interface PageHeaderProps {
    title: string;
    subtitle?: string;
    badge?: ReactNode;
    backHref?: string;
    backLabel?: string;
    backTitle?: string;
    actions?: ReactNode;
}

export function PageHeader({
    title,
    subtitle,
    badge,
    backHref,
    backLabel,
    backTitle,
    actions,
}: PageHeaderProps) {
    return (
        <Group component="header" justify="space-between" align="center" wrap="wrap" gap="md">
            <Group gap="md" align="center" wrap="wrap">
                {backHref && <BackButton href={backHref} label={backLabel} title={backTitle} />}
                <Stack gap={2}>
                    <Group gap="sm" align="center" wrap="wrap">
                        <Title order={1} size="h2" c="brand">
                            {title}
                        </Title>
                        {badge}
                    </Group>
                    {subtitle && (
                        <Text size="sm" c="dimmed" maw={720}>
                            {subtitle}
                        </Text>
                    )}
                </Stack>
            </Group>
            {actions && <Box>{actions}</Box>}
        </Group>
    );
}
