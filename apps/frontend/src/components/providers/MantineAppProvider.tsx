'use client';

import 'dayjs/locale/nl';
import '@salvemundi/validations/zod-nl';
import { useContext, type ReactNode } from 'react';
import { MantineContext, MantineProvider } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { Notifications } from '@mantine/notifications';
import { ClientErrorReporter } from '@/components/providers/ClientErrorReporter';
import { FocusModeProvider } from '@/components/providers/FocusModeProvider';
import { SeasonalEffectsProvider } from '@/components/providers/SeasonalEffectsProvider';
import { salveMundiTheme, salveMundiCssResolver } from '@/lib/config/theme';

export function EnsureMantineProvider({ children }: { children: ReactNode }) {
    const context = useContext(MantineContext);
    if (context) {
        return <>{children}</>;
    }

    return (
        <MantineProvider
            theme={salveMundiTheme}
            cssVariablesResolver={salveMundiCssResolver}
            defaultColorScheme="dark"
        >
            {children}
        </MantineProvider>
    );
}

export function MantineAppProvider({ children }: { children: ReactNode }) {
    return (
        <MantineProvider
            theme={salveMundiTheme}
            cssVariablesResolver={salveMundiCssResolver}
            defaultColorScheme="dark"
        >
            <DatesProvider settings={{ locale: 'nl', firstDayOfWeek: 1 }}>
                <FocusModeProvider>
                    <SeasonalEffectsProvider>
                        <ClientErrorReporter />
                        <Notifications />
                        {children}
                    </SeasonalEffectsProvider>
                </FocusModeProvider>
            </DatesProvider>
        </MantineProvider>
    );
}
