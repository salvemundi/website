import { Box, Container, Grid, GridCol, SimpleGrid, Stack, Title } from '@mantine/core';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import {
    DashboardHub,
    BirthdaysList,
    TopStickersList,
    ActivitySignupsList
} from '@/components/ui/beheer/dashboard/DashboardSections';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import {
    getDashboardPermissions,
    getDashboardStats,
    getUpcomingBirthdays,
    getRecentActivities,
    getTopStickers
} from '@/server/actions/public/dashboard.actions';
import { isBoardMember, isIctMember } from '@/shared/lib/permissions';

export const metadata = {
    title: 'Beheer Dashboard | SV Salve Mundi'
};

export default async function BeheerPage() {
    const access = await checkBeheerAccess().catch(() => null);
    if (!access || !access.user || !access.isAuthorized) {
        return (
            <BeheerUnauthorized
                title="Beheerderspaneel Fout"
                description="Je hebt geen toegang tot het beheerderspaneel."
            />
        );
    }

    const [
        permissions,
        stats,
        birthdays,
        activities,
        stickers
    ] = await Promise.all([
        getDashboardPermissions(),
        getDashboardStats(),
        getUpcomingBirthdays(),
        getRecentActivities(),
        getTopStickers()
    ]);

    const allPermissions = [
        permissions.includes('intro'),
        permissions.includes('reis'),
        permissions.includes('logging'),
        permissions.includes('sync'),
        permissions.includes('coupons'),
        permissions.includes('stickers'),
        permissions.includes('kroegentocht'),
        permissions.includes('cobo'),
        permissions.includes('camera'),
        permissions.includes('webshop'),
        permissions.includes('vacatures')
    ];
    const visibleCount = allPermissions.filter(Boolean).length;
    const isLimitedAccess = visibleCount <= 2;

    const hideStickers = isIctMember(access.user.committees) || isBoardMember(access.user.committees);
    const showStickers = !hideStickers && stickers.length > 0;
    const hasActivities = activities.length > 0;
    const hasBirthdays = birthdays.length > 0;
    const hasLimitedRightColumn = hasBirthdays || showStickers;
    const hasSidebar = hasActivities || hasBirthdays;

    return (
        <Container>
            <Stack gap="xl">
                <Title order={1} c="brand" ta="center">
                    Beheer Dashboard
                </Title>

                {isLimitedAccess ? (
                    <Stack gap="xl" w="100%">
                        <DashboardHub permissions={permissions} stats={stats} />
                        {(hasActivities || hasLimitedRightColumn) && (
                            <SimpleGrid cols={{ base: 1, md: hasActivities && hasBirthdays ? 2 : 1 }} spacing="lg">
                                {hasActivities && <ActivitySignupsList data={activities} />}
                                {hasLimitedRightColumn && (
                                    <Stack gap="lg">
                                        {hasBirthdays && <BirthdaysList data={birthdays} />}
                                        {showStickers && (
                                            <Box hiddenFrom="md">
                                                <TopStickersList data={stickers} />
                                            </Box>
                                        )}
                                    </Stack>
                                )}
                            </SimpleGrid>
                        )}
                    </Stack>
                ) : (
                    <Grid gap="xl" align="flex-start">
                        <GridCol span={hasSidebar ? { base: 12, lg: 8, xl: 9 } : 12}>
                            <Stack gap="xl">
                                <DashboardHub permissions={permissions} stats={stats} />
                                {showStickers && (
                                    <Box visibleFrom="md">
                                        <TopStickersList data={stickers} />
                                    </Box>
                                )}
                            </Stack>
                        </GridCol>

                        {hasSidebar && (
                            <GridCol span={{ base: 12, lg: 4, xl: 3 }}>
                                <Stack gap="xl">
                                    {hasActivities && <ActivitySignupsList data={activities} />}
                                    {hasBirthdays && <BirthdaysList data={birthdays} />}
                                </Stack>
                            </GridCol>
                        )}
                    </Grid>
                )}
            </Stack>
        </Container>
    );
}
