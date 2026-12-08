import BackButton from '@/components/ui/BackButton';
import { redirect } from 'next/navigation';
import { Container, Group, Stack } from '@mantine/core';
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
        <PublicPageShell title="Fotograaf aanvraag">
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    <Group>
                        <BackButton href="/profiel" />
                    </Group>
                    <Container size="md" p={0} w="100%">
                        <CameraRequestIsland
                            events={events}
                            committees={committees}
                            myCommitteeIds={myCommitteeIds}
                            photographers={photographers}
                            mine={mine}
                        />
                    </Container>
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
