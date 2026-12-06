import BackButton from '@/components/ui/BackButton';
import type { Metadata } from 'next';
import { Container, Group, Stack, Title } from '@mantine/core';
import { getCameraLoansDb, getCameraPhotographersDb, getCameraRequestsDb } from '@/server/queries/camera/beheer-camera.queries';
import BeheerCameraIsland from '@/components/islands/beheer/camera/BeheerCameraIsland';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { canAccess, canManageCamera } from '@/shared/lib/permissions';
import { connection } from 'next/server';

export const metadata: Metadata = {
    title: 'Camera Beheer | Salve Mundi',
    description: 'Beoordeel camera-aanvragen, wijs fotografen toe en beheer de camera-uitleen.',
};

export default async function BeheerCameraPage() {
    await connection();
    const [session, requests, photographers, loans] = await Promise.all([
        getEnrichedSession(),
        getCameraRequestsDb(),
        getCameraPhotographersDb(),
        getCameraLoansDb(),
    ]);

    const canManageCommittees = canAccess(session?.user.committees, 'commissies');
    const canManage = canManageCamera(session?.user.committees);

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <Group justify="space-between" wrap="wrap" gap="md">
                    <Group gap="md" wrap="wrap">
                        <BackButton href="/beheer" />
                        <Title order={1} size="h2" c="brand">
                            Camera Beheer
                        </Title>
                    </Group>
                </Group>

                <BeheerCameraIsland
                    requests={requests}
                    photographers={photographers.map(({ id, name }) => ({ id, name }))}
                    loans={loans}
                    canManageCommittees={canManageCommittees}
                    canManageCamera={canManage}
                />
            </Stack>
        </Container>
    );
}
