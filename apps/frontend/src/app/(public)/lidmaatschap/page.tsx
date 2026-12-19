import { connection } from 'next/server';
import { Box, Card, Container, SimpleGrid, Stack, Title } from '@mantine/core';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import MembershipFormIsland from '@/components/islands/membership/MembershipFormIsland';
import MembershipPaybackCalculatorIsland from '@/components/islands/membership/MembershipPaybackCalculatorIsland';
import MembershipStatusIsland from '@/components/islands/account/MembershipStatusIsland';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { fetchUserCommitteesDb, type Committee } from '@/server/internal/leden/leden-db.utils';
import { getCachedMembershipPaybackActivities } from '@/server/queries/activiteiten/public-conversion.queries';
import { hasActiveCommitteeMembership } from '@/shared/lib/permissions';
import { isActiveMember } from '@salvemundi/validations';
import { safeConsoleError } from '@/server/utils/logger';

export const metadata = {
    title: 'Word Lid | Salve Mundi',
    description: 'Beheer je lidmaatschap bij Salve Mundi.'
};

export default async function MembershipPage() {
    await connection();

    const session = await getEnrichedSession();

    const user = session?.user;
    const isGuest = !user;

    let committees: Committee[] = [];
    if (user) {
        try {
            committees = await fetchUserCommitteesDb(user.id);
        } catch (error) {
            safeConsoleError('[page.tsx][MembershipPage] Error fetching committees:', error);
        }
    }

    const isCommitteeMember = hasActiveCommitteeMembership(committees);
    const baseAmount = isCommitteeMember ? 10.00 : 20.00;
    const paybackActivities = isGuest ? await getCachedMembershipPaybackActivities() : [];

    return (
        <PublicPageShell
            title={isGuest ? 'Word Lid!' : 'Mijn Lidmaatschap'}
        >
            {isGuest ? (
                <Container size="xl" py="xl">
                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xl">
                        <Card padding="xl">
                            <Stack gap="lg">
                                <Title order={1} size="h2" c="brand">
                                    Inschrijven
                                </Title>
                                <MembershipFormIsland baseAmount={baseAmount} />
                            </Stack>
                        </Card>

                        <Box component="aside">
                            <MembershipPaybackCalculatorIsland activities={paybackActivities} />
                        </Box>
                    </SimpleGrid>
                </Container>
            ) : (
                <Container size="sm" py="xl">
                    <Card padding="xl">
                        <Stack gap="lg">
                            <Title order={1} size="h2" c="brand">
                                {isActiveMember(user) ? 'STATUS' : 'VERLENGEN'}
                            </Title>
                            <MembershipStatusIsland
                                user={user}
                                baseAmount={baseAmount}
                                isCommitteeMember={isCommitteeMember}
                            />
                        </Stack>
                    </Card>
                </Container>
            )}
        </PublicPageShell>
    );
}
