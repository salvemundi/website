import { notFound, redirect } from 'next/navigation';
import { Box } from '@mantine/core';
import ReisSettingsIsland from '@/components/islands/beheer/reis/ReisSettingsIsland';
import { getReisSiteSettings } from '@/server/queries/reis/public-reis.queries';
import { getTrips } from '@/server/queries/reis/beheer-reis.queries';
import { getFeatureFlagSettings } from '@/server/queries/beheer/feature-flags.queries';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { resolveSelectedBeheerTrip } from '@/lib/reis/trip-beheer.utils';

export const metadata = {
    title: 'Reis Instellingen | SV Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function ReisInstellingenPage({ searchParams }: PageProps) {
    await guardBeheerPage('reis');
    const resolvedSearchParams = await searchParams;
    const tripIdParam =
        typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;

    const [trips, settings, flagConfig] = await Promise.all([
        getTrips(),
        getReisSiteSettings(),
        getFeatureFlagSettings('/reis'),
    ]);

    const resolved = resolveSelectedBeheerTrip(trips, tripIdParam);
    if (resolved.notFound) {
        notFound();
    }

    if (!resolved.selectedTrip) {
        redirect('/beheer/reis/nieuw');
    }

    const defaultActiveTrip = resolved.activeTrips[0] ?? null;

    return (
        <Box w="100%">
            <ReisSettingsIsland
                trips={trips}
                selectedTrip={resolved.selectedTrip}
                isArchived={resolved.isArchived}
                defaultActiveTrip={defaultActiveTrip}
                initialSettings={{
                    show: settings?.show ?? false,
                }}
                canToggleVisibility={flagConfig.canToggleVisibility}
            />
        </Box>
    );
}
