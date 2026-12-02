import BackButton from '@/components/ui/BackButton';
import { redirect } from 'next/navigation';
import { Container, Group, Stack } from '@mantine/core';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { TransactionsIsland } from '@/components/islands/account/TransactionsIsland';
import { getUserTransactions } from '@/server/actions/profile/profiel.actions';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';

export const metadata = {
    title: 'Transacties | SV Salve Mundi',
    description: 'Bekijk je eerdere betalingen bij Salve Mundi.'
};

export default async function TransactiesPage() {
    const session = await getEnrichedSession();

    if (!session) {
        redirect('/');
    }

    const transactions = await getUserTransactions();

    return (
        <PublicPageShell title="Transacties">
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    <Group>
                        <BackButton href="/profiel" />
                    </Group>
                    <TransactionsIsland transactions={transactions} />
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
