import BackButton from '@/components/ui/BackButton';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Box, Container, Group, Stack } from '@mantine/core';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { getCachedPublicCommitteeBySlug } from '@/server/queries/commissies/public-committees.cache';
import { CommitteeDetail } from '@/components/ui/commissies/CommitteeDetail';

export const metadata: Metadata = {
    title: 'Bestuur | Salve Mundi',
    description: 'Het bestuur van Salve Mundi'
};

export default async function BestuurPage() {
    await connection();
    const committee = await getCachedPublicCommitteeBySlug('bestuur');

    if (!committee) {
        notFound();
    }

    return (
        <PublicPageShell>
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    <Group>
                        <BackButton href="/commissies" title="Terug naar overzicht" />
                    </Group>
                    <Box>
                        <CommitteeDetail committee={committee} />
                    </Box>
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
