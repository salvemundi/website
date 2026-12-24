import type { Metadata } from 'next';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import { Settings2, Plane, LayoutDashboard } from 'lucide-react';
import Link from '@/components/ui/Link';
import { Button, Card, Center, Container, Divider, Group, Paper, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import BeheerReisSwitcher, { ArchivedTripBanner } from '@/components/ui/beheer/BeheerReisSwitcher';
import BeheerReisTableIsland from '@/components/islands/beheer/reis/BeheerReisTableIsland';
import ReisVisibilityToggle from '@/components/islands/beheer/reis/ReisVisibilityToggle';
import { getReisSiteSettings } from '@/server/queries/reis/public-reis.queries';
import { getBeheerTrips, getBeheerTripById } from '@/server/actions/beheer/reis/beheer-reis-core.actions';
import { getTripSignups } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { getFeatureFlagSettings } from '@/server/queries/beheer/feature-flags.queries';
import { safeConsoleError } from '@/server/utils/logger';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { buildBeheerReisHref, resolveSelectedBeheerTrip } from '@/lib/reis/trip-beheer.utils';

interface BeheerReisPageProps {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ searchParams }: BeheerReisPageProps): Promise<Metadata> {
    const resolvedSearchParams = await searchParams;
    const tripIdParam = typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;
    const defaultTitle = 'Beheer Reis | SV Salve Mundi';

    if (!tripIdParam) {
        return { title: defaultTitle };
    }

    const tripId = Number(tripIdParam);
    if (!Number.isFinite(tripId) || !Number.isInteger(tripId) || tripId <= 0) {
        return { title: defaultTitle };
    }

    try {
        await requireBeheerFeature('reis');
        const trip = await getBeheerTripById(tripId);
        if (trip?.name) {
            return { title: `${trip.name} - Aanmeldingen | SV Salve Mundi` };
        }
    } catch {
        return { title: defaultTitle };
    }

    return { title: defaultTitle };
}

async function loadReisBeheerData(tripIdParam: string | undefined) {
    const [trips, settingsRes, flagConfig] = await Promise.all([
        getBeheerTrips(),
        getReisSiteSettings(),
        getFeatureFlagSettings('/reis'),
    ]);
    const reisSettings = settingsRes || { show: true };
    const canToggleVisibility = flagConfig.canToggleVisibility;

    if (trips.length === 0) {
        return { success: true as const, trips, noTrips: true as const };
    }

    const resolved = resolveSelectedBeheerTrip(trips, tripIdParam);
    if (resolved.notFound || !resolved.selectedTrip) {
        return { success: false as const, error: 'Reis niet gevonden', notFound: true as const };
    }

    const activeTrip = resolved.selectedTrip;
    const signups = await getTripSignups(activeTrip.id);

    const stats = {
        total: signups.filter((s) => s.status !== 'cancelled').length,
        confirmed: signups.filter((s) => s.status === 'confirmed').length,
        waitlist: signups.filter((s) => s.status === 'waitlist').length,
        depositPaid: signups.filter((s) => s.deposit_paid).length,
        fullPaid: signups.filter((s) => s.full_payment_paid).length,
    };

    return {
        success: true as const,
        trips,
        reisSettings,
        canToggleVisibility,
        activeTrip,
        isArchived: resolved.isArchived,
        defaultActiveTrip: resolved.activeTrips[0] ?? null,
        signups,
        stats,
        noTrips: false as const,
    };
}

type BeheerReisData = Awaited<ReturnType<typeof loadReisBeheerData>>;

export default async function BeheerReisPage({ searchParams }: BeheerReisPageProps) {
    await guardBeheerPage('reis');
    const resolvedSearchParams = await searchParams;
    const tripIdParam = typeof resolvedSearchParams.tripId === 'string' ? resolvedSearchParams.tripId : undefined;

    let data: BeheerReisData;
    try {
        data = await loadReisBeheerData(tripIdParam);
    } catch (error: unknown) {
        safeConsoleError('[beheer/reis/page.tsx][BeheerReisPage] Error loading beheer trip data:', error);
        const message = error instanceof Error ? error.message : '';
        if (message.toLowerCase().includes('toegang') || message.toLowerCase().includes('unauthorized')) {
            return <BeheerUnauthorized title="Geen Toegang" />;
        }
        throw error;
    }

    if (!data.success) {
        return <BeheerUnauthorized title="Reis niet gevonden" description={data.error} />;
    }

    if (data.noTrips) {
        return (
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <PageHeader title="Reis Beheer" backHref="/beheer" />
                    <NoTripsView />
                </Stack>
            </Container>
        );
    }

    const {
        trips,
        reisSettings,
        canToggleVisibility,
        activeTrip,
        isArchived,
        defaultActiveTrip,
        signups,
        stats,
    } = data;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={activeTrip.name ?? 'Reis'}
                    backHref="/beheer"
                    actions={
                        <Group gap="md" wrap="wrap">
                            <Paper withBorder px="md" py="xs" visibleFrom="xl">
                                <Group gap="md" wrap="nowrap">
                                    <StatItem label="Aanmeldingen" value={stats.total} />
                                    <Divider orientation="vertical" />
                                    <StatItem label="Bevestigd" value={stats.confirmed} color="success" />
                                    <Divider orientation="vertical" />
                                    <StatItem label="Wachtlijst" value={stats.waitlist} color="accent" />
                                    <Divider orientation="vertical" />
                                    <StatItem label="Aanbetaling" value={stats.depositPaid} color="brand" />
                                    <Divider orientation="vertical" />
                                    <StatItem label="Restbetaling" value={stats.fullPaid} color="brand" />
                                </Group>
                            </Paper>

                            <Group gap="xs" wrap="wrap">
                                <BeheerReisSwitcher trips={trips} activeTripId={activeTrip.id} />
                                <Button
                                    component={Link}
                                    href={buildBeheerReisHref('/beheer/reis/instellingen', activeTrip.id)}
                                    size="sm"
                                    leftSection={<Settings2 size={14} />}
                                >
                                    Instellingen
                                </Button>
                                <ReisVisibilityToggle
                                    initialVisible={reisSettings.show}
                                    canToggle={canToggleVisibility}
                                />
                            </Group>
                        </Group>
                    }
                />

                {isArchived && (
                    <ArchivedTripBanner trip={activeTrip} defaultActiveTrip={defaultActiveTrip} />
                )}

                <BeheerReisTableIsland
                    key={activeTrip.id}
                    trip={activeTrip}
                    initialSignups={signups}
                />
            </Stack>
        </Container>
    );
}

function StatItem({ label, value, color }: { label: string; value: number; color?: string }) {
    return (
        <Stack gap={2} align="center" px={4}>
            <Text size="xs" c="dimmed" fw={600} tt="uppercase" lh={1}>
                {label}
            </Text>
            <Text size="sm" fw={700} lh={1} c={color} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {value}
            </Text>
        </Stack>
    );
}

function NoTripsView() {
    return (
        <Center py="xl">
            <Card withBorder padding="xl" maw={560} w="100%" ta="center">
                <Stack align="center" gap="md" py="lg">
                    <ThemeIcon size="xl">
                        <Plane size={32} />
                    </ThemeIcon>
                    <Title order={2} size="h3" c="brand">
                        Geen reizen gevonden
                    </Title>
                    <Text size="sm" c="dimmed">
                        Er zijn momenteel geen actieve of geplande reizen in het systeem.
                    </Text>
                    <Button
                        component={Link}
                        href="/beheer/reis/instellingen"
                        leftSection={<LayoutDashboard size={16} />}
                    >
                        Nieuwe reis aanmaken
                    </Button>
                </Stack>
            </Card>
        </Center>
    );
}
