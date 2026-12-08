import { notFound, redirect } from 'next/navigation';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getPizzaRound, getPizzaFavorites } from '@/server/actions/public/pizza.actions';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { PizzaRoundIsland } from '@/components/islands/pizza/PizzaRoundIsland';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Pizza-ronde | SV Salve Mundi',
    description: 'Bestel mee met een pizza-ronde van Salve Mundi.'
};

export default async function PizzaRoundPage({ params }: { params: Promise<{ id: string }> }) {
    const session = await getEnrichedSession();
    if (!session) {
        redirect('/');
    }

    const { id } = await params;
    const detail = await getPizzaRound(id);
    if (!detail) {
        notFound();
    }

    const favorites = detail.round.isOpen ? await getPizzaFavorites() : undefined;

    return (
        <PublicPageShell title={detail.round.title}>
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <PageHeader title={detail.round.title} backHref="/pizza" />
                    <PizzaRoundIsland detail={detail} favorites={favorites} />
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
