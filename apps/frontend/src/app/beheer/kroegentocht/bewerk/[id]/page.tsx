import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import KroegentochtEventForm from '@/components/islands/beheer/kroegentocht/KroegentochtEventForm';
import { getPubCrawlEvent } from '@/server/actions/beheer/kroegentocht/beheer-kroegentocht-core.actions';
import { notFound } from 'next/navigation';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata = {
    title: 'Kroegentocht Event Bewerken | Salve Mundi'
};

interface EditKroegentochtPageProps {
    params: Promise<{ id: string }>;
}

export default async function EditKroegentochtPage({ params }: EditKroegentochtPageProps) {
    await guardBeheerPage('kroegentocht');
    const { id } = await params;
    const event = await getPubCrawlEvent(id).catch(() => null);

    if (!event) notFound();

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Event Bewerken"
                    subtitle={`Beheer de gegevens van ${event.name}`}
                    backHref="/beheer/kroegentocht"
                />

                <KroegentochtEventForm event={event} />
            </Stack>
        </Container>
    );
}
