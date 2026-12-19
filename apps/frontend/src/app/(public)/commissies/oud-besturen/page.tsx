import BackButton from '@/components/ui/BackButton';
import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { History } from 'lucide-react';
import { Box, Container, Divider, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import BoardHistoryTimeline from '@/components/ui/commissies/BoardHistoryTimeline';
import { getBoardHistory } from '@/server/actions/beheer/beheer-board.actions';

const getCachedBoardHistory = unstable_cache(
    async () => getBoardHistory(),
    ['public:board-history'],
    { revalidate: 300 }
);

export const metadata: Metadata = {
    title: 'Bestuursgeschiedenis | Salve Mundi',
    description: 'Overzicht van alle oud-besturen die Salve Mundi door de jaren heen hebben geleid.'
};

export default async function BoardHistoryPage() {
    await connection();

    const boards = await getCachedBoardHistory();

    return (
        <PublicPageShell>
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    <Group>
                        <BackButton href="/commissies/bestuur" title="Terug naar Huidig Bestuur" label="Huidig Bestuur" />
                    </Group>

                    <Box>
                        <Stack gap="xl">
                            <Stack align="center" ta="center" gap="md">
                                <ThemeIcon size="xl">
                                    <History size={32} />
                                </ThemeIcon>
                                <Title order={1} c="brand">
                                    Onze Geschiedenis
                                </Title>
                                <Text size="lg" c="dimmed" maw={680}>
                                    Sinds de oprichting van Salve Mundi hebben vele gedreven studenten zich ingezet om de vereniging te laten groeien.
                                    Hieronder vind je het overzicht van alle besturen die de basis hebben gelegd voor wat we vandaag zijn.
                                </Text>
                                <Divider w={96} size="md" color="brand" />
                            </Stack>

                            <BoardHistoryTimeline boards={boards} />
                        </Stack>
                    </Box>
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
