'use client';

import { EnsureMantineProvider } from '@/components/providers/MantineAppProvider';
import GlobalError from '@/components/ui/layout/GlobalError';

export default function ErrorBoundary({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <EnsureMantineProvider>
            <GlobalError error={error} reset={reset} />
        </EnsureMantineProvider>
    );
}
