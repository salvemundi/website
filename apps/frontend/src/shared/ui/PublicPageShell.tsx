import React from 'react';
import { Box } from '@mantine/core';

interface PublicPageShellProps {
    children: React.ReactNode;
}

export default function PublicPageShell({
    children,
}: PublicPageShellProps) {
    return (
        <Box mih="100dvh" w="100%">
            {children}
        </Box>
    );
}
