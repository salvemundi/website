import { redirect } from 'next/navigation';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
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
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <PageHeader title="Transacties" backHref="/profiel" />
                    <TransactionsIsland transactions={transactions} />
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
