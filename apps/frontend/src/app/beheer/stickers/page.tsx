import { Container, Divider, Group, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getStickers } from '@/server/actions/beheer/stickers/beheer-stickers.actions';
import StickerManagementIsland from '@/components/islands/beheer/StickerManagementIsland';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata = {
    title: 'Sticker Beheer | SV Salve Mundi',
    description: 'Beheer en modereer stickerlocaties.'
};

export default async function StickersBeheerPage() {
    await guardBeheerPage('stickers');
    const stickers = await getStickers();

    const publishedCount = stickers.filter(s => s.status === 'published').length;
    const draftCount = stickers.filter(s => s.status === 'draft' || !s.status).length;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Sticker Beheer"
                    backHref="/beheer"
                    actions={
                        <Paper withBorder px="md" py="xs">
                            <Group gap="md" wrap="nowrap">
                                <Stack gap={2} align="center" px={4}>
                                    <Text size="xs" c="dimmed" fw={600} lh={1}>Stickers</Text>
                                    <Text size="sm" fw={700} lh={1}>{stickers.length}</Text>
                                </Stack>
                                <Divider orientation="vertical" />
                                <Stack gap={2} align="center" px={4}>
                                    <Text size="xs" c="dimmed" fw={600} lh={1}>Gepubliceerd</Text>
                                    <Text size="sm" fw={700} lh={1} c="success">{publishedCount}</Text>
                                </Stack>
                                <Divider orientation="vertical" />
                                <Stack gap={2} align="center" px={4}>
                                    <Text size="xs" c="dimmed" fw={600} lh={1}>Afwachting</Text>
                                    <Text size="sm" fw={700} lh={1} c={draftCount > 0 ? 'accent' : undefined}>
                                        {draftCount}
                                    </Text>
                                </Stack>
                            </Group>
                        </Paper>
                    }
                />

                <StickerManagementIsland initialStickers={stickers} />
            </Stack>
        </Container>
    );
}

