import { Box } from '@mantine/core';
import ReisNewIsland from '@/components/islands/beheer/reis/ReisNewIsland';
import { getReisSiteSettings } from '@/server/queries/reis/public-reis.queries';
import { getTrips } from '@/server/queries/reis/beheer-reis.queries';
import { getFeatureFlagSettings } from '@/server/queries/beheer/feature-flags.queries';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata = {
    title: 'Nieuwe Reis | SV Salve Mundi',
};

export default async function ReisNieuwPage() {
    await guardBeheerPage('reis');

    const [trips, settings, flagConfig] = await Promise.all([
        getTrips(),
        getReisSiteSettings(),
        getFeatureFlagSettings('/reis'),
    ]);

    return (
        <Box w="100%">
            <ReisNewIsland
                trips={trips}
                initialSettings={{
                    show: settings?.show ?? false,
                }}
                canToggleVisibility={flagConfig.canToggleVisibility}
            />
        </Box>
    );
}
