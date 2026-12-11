import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getMyTickets } from '@/server/actions/events/activiteiten/activiteiten-status.actions';
import TicketListIsland from '@/components/islands/activiteiten/TicketListIsland';

export const metadata = {
    title: 'Mijn Tickets | Salve Mundi',
    description: 'Bekijk al je actieve tickets voor aankomende activiteiten.'
};

export default async function TicketsPage() {
    const tickets = await getMyTickets();

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader title="Mijn Tickets" backHref="/profiel" />
                <TicketListIsland tickets={tickets} />
            </Stack>
        </Container>
    );
}
