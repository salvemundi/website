import React from 'react';
import { Box } from '@mantine/core';

interface PublicPageShellProps {
    title?: string;
    subtitle?: string;
    description?: string;
    backLink?: string;
    children: React.ReactNode;
    fallback?: React.ReactNode;
    hideHeader?: boolean;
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
