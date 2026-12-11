'use client';

import '@mantine/core/styles.css';
import '@/app/globals.css';
import { ColorSchemeScript } from '@mantine/core';
import { EnsureMantineProvider } from '@/components/providers/MantineAppProvider';
import GlobalError from '@/components/ui/layout/GlobalError';

export default function RootGlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <html lang="nl">
            <head>
                <ColorSchemeScript defaultColorScheme="dark" />
            </head>
            <body>
                <EnsureMantineProvider>
                    <GlobalError error={error} reset={reset} />
                </EnsureMantineProvider>
            </body>
        </html>
    );
}
