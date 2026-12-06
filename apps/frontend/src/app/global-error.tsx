'use client';

import '@mantine/core/styles.css';
import '@/app/globals.css';
import { ColorSchemeScript, MantineProvider } from '@mantine/core';
import GlobalError from '@/components/ui/layout/GlobalError';
import { salveMundiCssResolver, salveMundiTheme } from '@/lib/config/theme';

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
                <MantineProvider
                    theme={salveMundiTheme}
                    cssVariablesResolver={salveMundiCssResolver}
                    defaultColorScheme="dark"
                >
                    <GlobalError error={error} reset={reset} />
                </MantineProvider>
            </body>
        </html>
    );
}
