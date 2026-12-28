import React from 'react';
import { Box, Group, SimpleGrid, Stack, Text, type SimpleGridProps } from '@mantine/core';

export interface MetadataListItem {
    label: string;
    value: React.ReactNode;
    icon?: React.ReactNode;
}

interface MetadataListProps {
    items: MetadataListItem[];
    cols?: SimpleGridProps['cols'];
}

export function MetadataList({
    items,
    cols = { base: 1, sm: 2 },
}: MetadataListProps) {
    return (
        <SimpleGrid cols={cols} spacing="md">
            {items.map((item) => (
                <Group key={item.label} align="flex-start" gap="xs" wrap="nowrap">
                    {item.icon && (
                        <Text span c="brand" lh={1} pt={2} style={{ flexShrink: 0 }} aria-hidden="true">
                            {item.icon}
                        </Text>
                    )}
                    <Stack gap={2} miw={0}>
                        <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                            {item.label}
                        </Text>
                        <Box fz="sm" fw={600}>
                            {item.value}
                        </Box>
                    </Stack>
                </Group>
            ))}
        </SimpleGrid>
    );
}
