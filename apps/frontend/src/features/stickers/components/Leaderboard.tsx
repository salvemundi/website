import { Trophy, Medal, Award } from 'lucide-react';
import { Box, Card, Center, Divider, Group, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import type { StickerLeaderboardEntry } from '@/server/actions/public/stickers.actions';
import type { EnrichedUser } from '@/types/auth';

interface LeaderboardProps {
    entries: StickerLeaderboardEntry[];
    currentUserEntry?: StickerLeaderboardEntry | null;
    currentUser?: EnrichedUser | null;
}

function LeaderboardRow({ entry, isMe }: { entry: StickerLeaderboardEntry; isMe: boolean }) {
    return (
        <Paper
            p="xs"
            bg={isMe ? 'var(--mantine-color-accent-light)' : 'var(--mantine-color-body)'}
            style={{
                border: isMe
                    ? '1px solid var(--mantine-color-accent-outline)'
                    : '1px solid var(--mantine-color-default-border)',
            }}
        >
            <Group justify="space-between" wrap="nowrap" gap="sm">
                <Group gap="sm" wrap="nowrap" miw={0} flex={1}>
                    <Center
                        w={28}
                        h={28}
                        bg="var(--mantine-color-default)"
                        style={{
                            borderRadius: '9999px',
                            flexShrink: 0,
                            border: '1px solid var(--mantine-color-default-border)',
                        }}
                    >
                        <Text size="xs" fw={700} c={isMe ? 'accent' : 'dimmed'}>
                            #{entry.rank}
                        </Text>
                    </Center>
                    <Text size="sm" fw={600} truncate>
                        {entry.name}
                    </Text>
                </Group>
                <Text size="xs" fw={700} c="dimmed" style={{ flexShrink: 0 }}>
                    {entry.count} sticker{entry.count !== 1 ? 's' : ''}
                </Text>
            </Group>
        </Paper>
    );
}

export default function Leaderboard({ entries, currentUserEntry, currentUser }: LeaderboardProps) {
    const top5 = entries.slice(0, 5);
    const podium = top5.slice(0, 3);
    const rest = top5.slice(3, 5);

    const podiumDisplay: (StickerLeaderboardEntry | null)[] = [
        podium[1] ?? null,
        podium[0] ?? null,
        podium[2] ?? null,
    ];

    return (
        <Card padding="lg">
            <Stack gap="md">
                <Group justify="space-between">
                    <Stack gap={0}>
                        <Title order={2} size="h3" c="brand">
                            Leaderboard
                        </Title>
                        <Text size="xs" c="dimmed" fw={600}>
                            Top 5 plakkers
                        </Text>
                    </Stack>
                    <Text span c="accent" lh={1}>
                        <Trophy size={24} />
                    </Text>
                </Group>

                {top5.length === 0 ? (
                    <Center
                        p="xl"
                        style={{
                            borderRadius: 'var(--mantine-radius-md)',
                            border: '2px dashed var(--mantine-color-default-border)',
                        }}
                    >
                        <Text size="sm" fw={500} c="dimmed" fs="italic" ta="center">
                            Geen plakkers gevonden...
                        </Text>
                    </Center>
                ) : (
                    <Stack gap="md">
                        <SimpleGrid cols={3} spacing="xs" style={{ alignItems: 'end' }}>
                            {podiumDisplay.map((user, idx) => {
                                if (!user) return <Box key={idx} />;

                                const isGold = idx === 1;
                                const isSilver = idx === 0;
                                const isMe = Boolean(currentUser && String(user.id) === String(currentUser.id));

                                const bgVar = isGold
                                    ? 'var(--mantine-color-accent-filled)'
                                    : isSilver
                                        ? 'var(--mantine-color-lightPurple-filled)'
                                        : 'var(--mantine-color-purple-filled)';
                                const fgColor = isGold ? 'var(--mantine-color-darkBase-filled)' : 'var(--mantine-color-white)';
                                const labelColor = isGold ? 'accent' : isSilver ? 'lightPurple' : 'brand';

                                return (
                                    <Stack key={user.id} align="center" gap="xs">
                                        <Box pos="relative">
                                            <Center
                                                w={{ base: 48, md: 64 }}
                                                h={{ base: 48, md: 64 }}
                                                bg={bgVar}
                                                c={fgColor}
                                                fw={700}
                                                fz={{ base: 'md', md: 'lg' }}
                                                style={{
                                                    borderRadius: '9999px',
                                                    border: isMe ? '3px solid var(--mantine-color-white)' : '2px solid transparent',
                                                    transform: isGold ? 'scale(1.08)' : undefined,
                                                    boxShadow: 'var(--mantine-shadow-md)',
                                                }}
                                            >
                                                {user.name ? user.name.split(' ').map((x) => x[0]).slice(0, 2).join('') : '#'}
                                            </Center>
                                            <Center
                                                pos="absolute"
                                                bottom={-4}
                                                right={-4}
                                                w={24}
                                                h={24}
                                                bg={bgVar}
                                                c={fgColor}
                                                style={{
                                                    borderRadius: '9999px',
                                                    border: '2px solid var(--mantine-color-default)',
                                                    boxShadow: 'var(--mantine-shadow-sm)',
                                                }}
                                            >
                                                {isGold ? <Trophy size={12} /> : isSilver ? <Medal size={12} /> : <Award size={12} />}
                                            </Center>
                                        </Box>

                                        <Stack gap={0} w="100%" px={4} align="center">
                                            <Text size="xs" fw={600} truncate w="100%" ta="center">
                                                {user.name}
                                            </Text>
                                            <Text size="xs" fw={700} c={labelColor}>
                                                {user.count} stickers
                                            </Text>
                                        </Stack>

                                        <Center
                                            w="100%"
                                            h={isGold ? { base: 64, md: 80 } : isSilver ? { base: 48, md: 64 } : { base: 32, md: 48 }}
                                            bg={bgVar}
                                            c={fgColor}
                                            fw={700}
                                            fz="xs"
                                            style={{
                                                borderTopLeftRadius: 'var(--mantine-radius-md)',
                                                borderTopRightRadius: 'var(--mantine-radius-md)',
                                            }}
                                        >
                                            {isGold ? '1' : isSilver ? '2' : '3'}
                                        </Center>
                                    </Stack>
                                );
                            })}
                        </SimpleGrid>

                        {rest.length > 0 && (
                            <Stack gap="xs">
                                {rest.map((entry) => {
                                    const isMe = Boolean(currentUser && String(entry.id) === String(currentUser.id));
                                    return <LeaderboardRow key={entry.id} entry={entry} isMe={isMe} />;
                                })}
                            </Stack>
                        )}

                        {currentUserEntry && !top5.some((e) => e.id === currentUserEntry.id) && (
                            <Stack gap="xs">
                                <Divider label="Jouw positie" labelPosition="center" />
                                <LeaderboardRow entry={currentUserEntry} isMe />
                            </Stack>
                        )}
                    </Stack>
                )}
            </Stack>
        </Card>
    );
}
