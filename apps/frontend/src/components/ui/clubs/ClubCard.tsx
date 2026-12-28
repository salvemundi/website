import { Lock, MessageCircle } from 'lucide-react';
import Image from 'next/image';
import Link from '@/components/ui/Link';
import { Box, Button, Card, CardSection, Spoiler, Stack, Text, Title } from '@mantine/core';
import { getImageUrl } from '@/lib/utils/image-utils';
import { stripHtmlToText } from '@/lib/utils/html-utils';
import { DiscordIcon } from '@/shared/icons/social';
import { ROUTES } from '@/lib/config/routes';
import type { PublicClub } from '@/server/queries/clubs/public-clubs.utils';

import { FallbackLogo } from '@/components/ui/media/FallbackLogo';

interface ClubCardProps {
    club: PublicClub;
    index?: number;
    isActiveMember?: boolean;
}

export const ClubCard = ({ club, index = 0, isActiveMember = false }: ClubCardProps) => {
    const hasImage = !!club.image;
    const imageUrl = getImageUrl(club.image);
    const description = club.description ? stripHtmlToText(club.description) : null;

    return (
        <Card h="100%" padding="lg" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <CardSection
                pos="relative"
                h={244}
                style={{
                    overflow: 'hidden',
                    background: 'linear-gradient(135deg, var(--mantine-color-brand-light), var(--mantine-color-purple-filled))',
                }}
            >
                {!hasImage ? (
                    <Box pos="relative" w="100%" h="100%" p={48} style={{ opacity: 0.4 }}>
                        <FallbackLogo
                            alt={club.name}
                            className="object-contain"
                            priority={index < 4}
                        />
                    </Box>
                ) : (
                    <Image
                        src={imageUrl}
                        alt={club.name}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                        className="object-cover"
                        priority={index < 4}
                    />
                )}
                <Box
                    pos="absolute"
                    inset={0}
                    style={{
                        pointerEvents: 'none',
                        background: 'linear-gradient(to top, var(--overlay-scrim-subtle), transparent)',
                    }}
                />
            </CardSection>

            <Stack flex={1} justify="space-between" pt="lg" gap="md">
                <Stack gap="sm">
                    <Title
                        order={3}
                        size="h3"
                        c="brand"
                        style={{ overflowWrap: 'break-word', hyphens: 'auto' }}
                    >
                        {club.name}
                    </Title>

                    {description && (
                        <Spoiler maxHeight={68} showLabel="Lees meer" hideLabel="Minder tonen">
                            <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-line' }}>
                                {description}
                            </Text>
                        </Spoiler>
                    )}
                </Stack>

                {(club.has_whatsapp || club.has_discord) && (
                    <Stack gap="xs" mt="auto">
                        {isActiveMember ? (
                            <>
                                {club.whatsapp_link && (
                                    <Button
                                        component="a"
                                        href={club.whatsapp_link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        fullWidth
                                        leftSection={<MessageCircle size={16} />}
                                    >
                                        WhatsApp groep
                                    </Button>
                                )}

                                {club.discord_link && (
                                    <Button
                                        component="a"
                                        href={club.discord_link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        fullWidth
                                        leftSection={<DiscordIcon width={16} height={16} />}
                                    >
                                        Discord
                                    </Button>
                                )}
                            </>
                        ) : (
                            <Button
                                component={Link}
                                href={ROUTES.MEMBERSHIP}
                                variant="outline"
                                fullWidth
                                leftSection={<Lock size={16} />}
                                title="Alleen zichtbaar voor leden met een actief lidmaatschap"
                            >
                                Alleen voor leden
                            </Button>
                        )}
                    </Stack>
                )}
            </Stack>
        </Card>
    );
};
