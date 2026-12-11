import type { Metadata } from 'next';
import { Alert, Container, Stack } from '@mantine/core';
import { AlertTriangle } from 'lucide-react';
import { connection } from 'next/server';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getCameraRequestsDb } from '@/server/queries/camera/beheer-camera.queries';
import { getPhotographerCalendarToken } from '@/server/queries/camera/fotografen-calendar';
import FotografenHeaderActions from '@/components/islands/beheer/camera/FotografenHeaderActions';
import FotoStatusIsland, { type FotoStatusRow } from '@/components/islands/beheer/camera/FotoStatusIsland';
import { resolveBeheerAccess } from '@/server/auth/auth-utils';
import { safeConsoleError } from '@/server/utils/logger';

export const metadata: Metadata = {
    title: "Foto-status | Fotografen | Salve Mundi",
    description: "Overzicht per geweest evenement of de foto's nog gedit moeten worden, in bewerking zijn of online staan.",
};

export default async function FotoStatusPage() {
    await connection();
    const access = await resolveBeheerAccess();
    const calendarToken = await getPhotographerCalendarToken(access.user);
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });

    let rows: FotoStatusRow[] | null = null;
    let loadError: string | null = null;
    try {
        const requests = await getCameraRequestsDb();
        // Alleen goedgekeurde aanvragen van evenementen die al geweest zijn (of vandaag zijn).
        rows = requests
            .filter((r) => r.status === 'approved' && r.start_date <= today)
            .map((r) => ({
                id: r.id,
                event_id: r.event_id,
                event_name: r.event_name,
                start_date: r.start_date,
                end_date: r.end_date,
                photographer_name: r.assigned_photographer_name,
                photo_status: r.photo_status,
            }));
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
