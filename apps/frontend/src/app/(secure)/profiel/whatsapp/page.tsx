import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Container, Stack } from '@mantine/core';
import { getWhatsAppGroups } from '@/server/actions/profile/profiel.actions';
import { getDocumenten } from '@/server/queries/website/public-website.queries';
import { WhatsAppGroupsIsland } from '@/components/islands/social/WhatsAppGroupsIsland';
import { PageHeader } from '@/shared/ui/PageHeader';
import { isActiveMember } from '@salvemundi/validations';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getImageUrl } from '@/lib/utils/image-utils';
import { safeConsoleError } from '@/shared/lib/logger';

const CHAT_RULES_TITLE = 'chat regels';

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

    const [groups, documents] = await Promise.all([getWhatsAppGroups(), getDocumenten()]);
    const chatRulesFile = documents.find((doc) => doc.title.trim().toLowerCase() === CHAT_RULES_TITLE)?.file;
    const gedragscodeUrl = chatRulesFile ? getImageUrl(chatRulesFile) : null;

    if (!gedragscodeUrl) {
        safeConsoleError('[profiel/whatsapp/page.tsx]', 'Document "Chat regels" not found, showing text without link');
    }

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
