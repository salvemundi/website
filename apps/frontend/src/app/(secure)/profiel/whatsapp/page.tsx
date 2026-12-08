import BackButton from '@/components/ui/BackButton';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Container, Group, Stack, Text, Title } from '@mantine/core';
import { getWhatsAppGroups } from '@/server/actions/profile/profiel.actions';
import { WhatsAppGroupsIsland } from '@/components/islands/social/WhatsAppGroupsIsland';
import { isActiveMember } from '@salvemundi/validations';
import { getEnrichedSession } from '@/server/auth/auth-utils';

export const metadata: Metadata = {
    title: 'WhatsApp Groepen | SV Salve Mundi',
    description: 'Word lid van onze exclusieve WhatsApp groepen voor leden.'
};

export default async function WhatsAppGroepenPage() {
    const session = await getEnrichedSession();

    if (!session?.user) {
        redirect('/');
    }

    if (!isActiveMember(session.user)) {
        redirect('/lidmaatschap');
    }

    const groups = await getWhatsAppGroups();
    const gedragscodeUrl = '/gedragscode';

    return (
        <Container size="xl" py="xl">
            <Stack gap="xl">
                <Stack component="header" gap="md">
                    <Group>
                        <BackButton href="/profiel" />
                    </Group>
                    <Title order={1}>WhatsApp Groepen</Title>
                    <Text size="lg" c="dimmed" maw={720}>
                        Word lid van onze WhatsApp groepen om verbonden te blijven.
                    </Text>
                </Stack>

                <WhatsAppGroupsIsland groups={groups} gedragscodeUrl={gedragscodeUrl} />
            </Stack>
        </Container>
    );
}
