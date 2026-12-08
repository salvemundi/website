import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import KroegentochtEventForm from '@/components/islands/beheer/kroegentocht/KroegentochtEventForm';

export const metadata = {
    title: 'Nieuw Kroegentocht Event | Salve Mundi'
};

export default async function NewKroegentochtPage() {
    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Nieuw Event"
                    subtitle="Maak een nieuwe kroegentocht aan"
                    backHref="/beheer/kroegentocht"
                />

                <KroegentochtEventForm />
            </Stack>
        </Container>
    );
}
