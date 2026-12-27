import type { Metadata } from 'next';
import { Card, Container, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { FocusModeScope } from '@/components/providers/FocusModeProvider';
import NdaSignIsland from '@/components/islands/nda/NdaSignIsland';
import { getMyNdaToSign } from '@/server/actions/nda/member-nda.actions';

export const metadata: Metadata = {
    title: 'NDA Ondertekenen | SV Salve Mundi'
};

export default async function SignNdaPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const nda = await getMyNdaToSign(Number(id));

    return (
        <FocusModeScope>
            <Container size="md" py="lg">
                <Stack gap="lg">
                    <PageHeader title="NDA Ondertekenen" backHref="/profiel/nda" backLabel="Terug naar mijn NDA's" />

                    {'error' in nda ? (
                        <Card padding="xl">
                            <Text c="dimmed" ta="center">{nda.error}</Text>
                        </Card>
                    ) : (
                        <NdaSignIsland
                            signatureId={nda.signatureId}
                            committeeName={nda.committeeName}
                            documentFileId={nda.documentFileId}
                        />
                    )}
                </Stack>
            </Container>
        </FocusModeScope>
    );
}
