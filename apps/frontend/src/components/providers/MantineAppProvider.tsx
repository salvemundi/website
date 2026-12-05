'use client';

import 'dayjs/locale/nl';
import type { ReactNode } from 'react';
import { MantineProvider } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { Notifications } from '@mantine/notifications';
import { ClientErrorReporter } from '@/components/providers/ClientErrorReporter';
import { salveMundiTheme, salveMundiCssResolver } from '@/lib/config/theme';

export function MantineAppProvider({ children }: { children: ReactNode }) {
    return (
        <MantineProvider
            theme={salveMundiTheme}
            cssVariablesResolver={salveMundiCssResolver}
            defaultColorScheme="dark"
        >
            <DatesProvider settings={{ locale: 'nl', firstDayOfWeek: 1 }}>
                <ClientErrorReporter />
                <Notifications />
                {children}
            </DatesProvider>
        </MantineProvider>
    );
}
