import BackButton from '@/components/ui/BackButton';
import { redirect } from 'next/navigation';
import { Container, Group, Stack } from '@mantine/core';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getPizzaStats } from '@/server/actions/public/pizza.actions';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { PizzaStatsIsland } from '@/components/islands/pizza/PizzaStatsIsland';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Pizza-statistieken | SV Salve Mundi',
    description: 'Jouw persoonlijke pizza-statistieken.'
};

export default async function PizzaStatsPage() {
    const session = await getEnrichedSession();
    if (!session) {
        redirect('/');
    }

    const stats = await getPizzaStats();

    return (
        <PublicPageShell title="Pizza-statistieken">
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    <Group>
                        <BackButton href="/pizza" />
                    </Group>
                    <PizzaStatsIsland stats={stats} />
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
