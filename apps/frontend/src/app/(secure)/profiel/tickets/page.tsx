import BackButton from '@/components/ui/BackButton';
import { Container, Group, Stack, VisuallyHidden } from '@mantine/core';
import { getMyTickets } from '@/server/actions/events/activiteiten/activiteiten-status.actions';
import TicketListIsland from '@/components/islands/activiteiten/TicketListIsland';

export const metadata = {
    title: 'Mijn Tickets | Salve Mundi',
    description: 'Bekijk al je actieve tickets voor aankomende activiteiten.'
};

export default async function TicketsPage() {
    const tickets = await getMyTickets();

    return (
        <Container size="xl" py="xl">
            <VisuallyHidden component="h1">Mijn Tickets</VisuallyHidden>
            <Stack gap="xl">
                <Group>
                    <BackButton href="/profiel" />
                </Group>
                <TicketListIsland tickets={tickets} />
            </Stack>
        </Container>
    );
}
