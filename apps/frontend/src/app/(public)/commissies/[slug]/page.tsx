import BackButton from '@/components/ui/BackButton';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Box, Container, Group, Stack } from '@mantine/core';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { CommitteeDetail } from '@/components/ui/commissies/CommitteeDetail';
import { getCachedPublicCommitteeBySlug } from '@/server/queries/commissies/public-committees.cache';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const committee = await getCachedPublicCommitteeBySlug(slug);

    if (!committee) {
        return {
            title: 'Commissie niet gevonden | Salve Mundi'
        };
    }

    return {
        title: `${committee.name} | Salve Mundi`,
        description: committee.description || 'Lees meer over deze commissie en wat zij doet voor Salve Mundi.'
    };
}

export default async function CommitteePage(props: { params: Promise<{ slug: string }> }) {
    const { slug } = await props.params;

    const committee = await getCachedPublicCommitteeBySlug(slug);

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
