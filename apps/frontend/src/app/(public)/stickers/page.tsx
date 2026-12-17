import { Box, Flex } from '@mantine/core';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { getPublicStickers } from '@/server/queries/stickers/public-stickers.queries';
import { getStickerLeaderboardTop5 } from '@/server/actions/public/stickers.actions';
import { isActiveMember as checkActiveMember } from '@salvemundi/validations';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import StickerMapBridge from '@/features/stickers/islands/StickerMapBridge';
import Leaderboard from '@/features/stickers/components/Leaderboard';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Stickerkaart | Salve Mundi',
    description: 'Bekijk waar onze stickers over de hele wereld zijn geplakt!'
};

export default async function StickersPage() {
    const [stickers, session] = await Promise.all([
        getPublicStickers(),
        getEnrichedSession()
    ]);

    const currentUser = session?.user ?? null;
    const isActiveMember = checkActiveMember(currentUser);
    const activeUser = isActiveMember ? currentUser : null;
    const isLoggedIn = !!activeUser;
    const leaderboardData = isLoggedIn
        ? await getStickerLeaderboardTop5()
        : { top5: [], currentUserEntry: null };

    return (
        <PublicPageShell
            title="Stickerkaart"
            description="Onze leden reizen de hele wereld over. Bekijk hier waar de Salve Mundi stickers allemaal te vinden zijn!"
        >
            <Box
                h={{ base: 'auto', lg: 'calc(100dvh - var(--header-total-height))' }}
                mih={{ base: 0, lg: 600 }}
                w="100%"
                p={{ base: 'sm', sm: 'md', md: 'xl' }}
                style={{ overflowX: 'clip' }}
            >
                <Flex
                    h={{ base: 'auto', lg: '100%' }}
                    direction={{ base: 'column', lg: 'row' }}
                    align="stretch"
                    gap={{ base: 'md', lg: 'xl' }}
                >
                    <Box
                        flex={{ base: 'none', lg: 1 }}
                        miw={0}
                        h={{ base: isLoggedIn ? '58dvh' : '72dvh', lg: '100%' }}
                        mih={{ base: 400, lg: 0 }}
                        style={{ order: 1 }}
                    >
                        <StickerMapBridge
                            initialStickers={stickers}
                            user={activeUser}
                        />
                    </Box>

                    {isLoggedIn && (
                        <Box
                            w={{ base: '100%', lg: 360 }}
                            h="auto"
                            style={{ order: 2, flexShrink: 0, alignSelf: 'flex-start' }}
                        >
                            <Leaderboard
                                entries={leaderboardData.top5}
                                currentUserEntry={leaderboardData.currentUserEntry}
                                currentUser={activeUser}
                            />
                        </Box>
                    )}
                </Flex>
            </Box>
        </PublicPageShell>
    );
}
