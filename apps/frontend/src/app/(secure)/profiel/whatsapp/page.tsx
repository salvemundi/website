import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Container, Stack } from '@mantine/core';
import { getWhatsAppGroups } from '@/server/actions/profile/profiel.actions';
import { WhatsAppGroupsIsland } from '@/components/islands/social/WhatsAppGroupsIsland';
import { PageHeader } from '@/shared/ui/PageHeader';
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
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="WhatsApp Groepen"
                    subtitle="Word lid van onze WhatsApp groepen om verbonden te blijven."
                    backHref="/profiel"
                />
                <WhatsAppGroupsIsland groups={groups} gedragscodeUrl={gedragscodeUrl} />
            </Stack>
        </Container>
    );
}
