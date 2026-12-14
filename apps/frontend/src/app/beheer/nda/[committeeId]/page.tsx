import type { Metadata } from 'next';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { notFound } from 'next/navigation';
import NdaCommitteeDetailIsland from '@/components/islands/beheer/nda/NdaCommitteeDetailIsland';
import { getCommitteeNdaDetail } from '@/server/actions/beheer/nda/beheer-nda-templates.actions';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata: Metadata = {
    title: 'NDA Commissie | SV Salve Mundi'
};

export default async function BeheerNdaCommitteePage({ params }: { params: Promise<{ committeeId: string }> }) {
    await guardBeheerPage('nda');
    const { committeeId } = await params;
    const id = Number(committeeId);

    const detail = await getCommitteeNdaDetail(id);

    if (!detail) {
        notFound();
    }

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader title={`NDA — ${detail.committee.name}`} backHref="/beheer/nda" />

                <NdaCommitteeDetailIsland detail={detail} />
            </Stack>
        </Container>
    );
}
