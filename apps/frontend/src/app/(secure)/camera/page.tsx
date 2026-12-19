import { redirect } from 'next/navigation';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { isActiveMember } from '@salvemundi/validations';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getCameraPageData } from '@/server/actions/public/camera.actions';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { CameraRequestIsland } from '@/components/islands/camera/CameraRequestIsland';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Fotograaf aanvraag | SV Salve Mundi',
    description: 'Vraag de verenigingscamera en eventueel een fotograaf aan voor een activiteit.',
};

export default async function CameraPage() {
    const session = await getEnrichedSession();
    if (!session) {
        redirect('/');
    }
    if (!isActiveMember(session.user)) {
        redirect('/profiel');
    }

    const { events, committees, myCommitteeIds, photographers, mine } = await getCameraPageData();

    return (
        <PublicPageShell>
            <Container size="md" py="lg">
                <Stack gap="lg">
                    <PageHeader title="Fotograaf aanvraag" backHref="/profiel" />
                    <CameraRequestIsland
                        events={events}
                        committees={committees}
                        myCommitteeIds={myCommitteeIds}
                        photographers={photographers}
                        mine={mine}
                    />
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
