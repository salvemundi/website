import type { Metadata } from 'next';
import { Alert, Container, Stack } from '@mantine/core';
import { AlertTriangle } from 'lucide-react';
import { connection } from 'next/server';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getCameraPhotoStatusDb } from '@/server/queries/camera/beheer-camera.queries';
import { getPhotographerCalendarToken } from '@/server/queries/camera/fotografen-calendar';
import FotografenHeaderActions from '@/components/islands/beheer/camera/FotografenHeaderActions';
import FotoStatusIsland, { type FotoStatusRow } from '@/components/islands/beheer/camera/FotoStatusIsland';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { safeConsoleError } from '@/server/utils/logger';

export const metadata: Metadata = {
    title: "Foto-status | Fotografen | Salve Mundi",
    description: "Overzicht per geweest evenement of de foto's nog geëdit moeten worden, in bewerking zijn of online staan.",
};

export default async function FotoStatusPage() {
    await connection();
    const access = await guardBeheerPage('camera');
    const calendarToken = await getPhotographerCalendarToken(access.user);
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });

    let rows: FotoStatusRow[] | null = null;
    let loadError: string | null = null;
    try {
        // Goedgekeurde aanvragen van afgelopen evenementen (einddatum vóór vandaag, gelijk aan het archief).
        rows = await getCameraPhotoStatusDb(today);
    } catch (error) {
        safeConsoleError('[beheer/camera/fotos/page.tsx][FotoStatusPage] Failed to load photo status:', error);
        loadError = 'De foto-status kon niet worden geladen door een database- of serverfout. Probeer het later opnieuw.';
    }

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Fotografen"
                    subtitle="Foto-status per geweest evenement"
                    backHref="/beheer"
                    actions={<FotografenHeaderActions active="fotos" calendarToken={calendarToken} />}
                />
                {loadError || !rows ? (
                    <Alert color="error" title="Laden mislukt" icon={<AlertTriangle size={16} />}>
                        {loadError}
                    </Alert>
                ) : (
                    <FotoStatusIsland rows={rows} />
                )}
            </Stack>
        </Container>
    );
}
