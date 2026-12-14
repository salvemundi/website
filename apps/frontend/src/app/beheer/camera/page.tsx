import type { Metadata } from 'next';
import { Alert, Container, Stack } from '@mantine/core';
import { AlertTriangle } from 'lucide-react';
import { PageHeader } from '@/shared/ui/PageHeader';
import {
    getCameraLoansDb,
    getCameraPhotographersDb,
    getCameraRequestsDb,
    getCameraScheduleOptionsDb,
} from '@/server/queries/camera/beheer-camera.queries';
import BeheerCameraIsland from '@/components/islands/beheer/camera/BeheerCameraIsland';
import FotografenHeaderActions from '@/components/islands/beheer/camera/FotografenHeaderActions';
import { getPhotographerCalendarToken } from '@/server/queries/camera/fotografen-calendar';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { canManageCamera } from '@/shared/lib/permissions';
import { safeConsoleError } from '@/server/utils/logger';
import { connection } from 'next/server';

export const metadata: Metadata = {
    title: 'Fotografen | Salve Mundi',
    description: 'Beoordeel fotograaf-aanvragen, wijs fotografen toe en beheer de camera-uitleen.',
};

export default async function BeheerCameraPage() {
    await connection();
    const access = await guardBeheerPage('camera');
    const canManage = canManageCamera(access.user.committees);
    const calendarToken = await getPhotographerCalendarToken(access.user);

    let data: {
        requests: Awaited<ReturnType<typeof getCameraRequestsDb>>;
        photographers: Awaited<ReturnType<typeof getCameraPhotographersDb>>;
        loans: Awaited<ReturnType<typeof getCameraLoansDb>>;
        scheduleOptions: Awaited<ReturnType<typeof getCameraScheduleOptionsDb>>;
    } | null = null;
    let loadError: string | null = null;

    try {
        const [requests, photographers, loans, scheduleOptions] = await Promise.all([
            getCameraRequestsDb(),
            getCameraPhotographersDb(),
            getCameraLoansDb(),
            getCameraScheduleOptionsDb(),
        ]);
        data = { requests, photographers, loans, scheduleOptions };
    } catch (error) {
        safeConsoleError('[beheer/camera/page.tsx][BeheerCameraPage] Failed to load camera data:', error);
        loadError = 'De camera-gegevens konden niet worden geladen door een database- of serverfout. Controleer de systeemlogs en probeer het later opnieuw.';
    }

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Fotografen"
                    backHref="/beheer"
                    actions={<FotografenHeaderActions active="planning" calendarToken={calendarToken} />}
                />

                {loadError || !data ? (
                    <Alert color="error" title="Laden mislukt" icon={<AlertTriangle size={16} />}>
                        {loadError}
                    </Alert>
                ) : (
                    <BeheerCameraIsland
                        requests={data.requests}
                        photographers={data.photographers.map(({ id, name }) => ({ id, name }))}
                        loans={data.loans}
                        scheduleOptions={data.scheduleOptions}
                        canManageCamera={canManage}
                    />
                )}
            </Stack>
        </Container>
    );
}
