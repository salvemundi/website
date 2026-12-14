import type { Metadata } from 'next';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import NdaOverviewIsland from '@/components/islands/beheer/nda/NdaOverviewIsland';
import { getNdaOverview } from '@/server/actions/beheer/nda/beheer-nda-templates.actions';
import { getNdaSettings, getBestuurMembersForSecretaryPicker } from '@/server/actions/beheer/nda/beheer-nda-settings.actions';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata: Metadata = {
    title: 'NDA Beheer | SV Salve Mundi'
};

export default async function BeheerNdaPage() {
    await guardBeheerPage('nda');
    const [overview, settings, bestuurMembers] = await Promise.all([
        getNdaOverview(),
        getNdaSettings(),
        getBestuurMembersForSecretaryPicker(),
    ]);

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="NDA Beheer"
                    subtitle="Geheimhoudingsverklaringen per commissie"
                    backHref="/beheer"
                />

                <NdaOverviewIsland
                    initialOverview={overview}
                    bestuurMembers={bestuurMembers}
                    initialSecretaryUserId={settings.secretaryUserId}
                    initialIsActive={settings.isActive}
                />
            </Stack>
        </Container>
    );
}
