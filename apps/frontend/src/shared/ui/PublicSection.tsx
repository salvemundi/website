import React from 'react';
import { Box, type BoxProps } from '@mantine/core';

interface PublicSectionProps {
    children: React.ReactNode;
    pt?: BoxProps['pt'];
    pb?: BoxProps['pb'];
}

export function PublicSection({
    children,
    pt = { base: 32, md: 56 },
    pb = { base: 32, md: 56 },
}: PublicSectionProps) {
    return (
        <Box pt={pt} pb={pb} w="100%">
            {children}
        </Box>
    );
}
