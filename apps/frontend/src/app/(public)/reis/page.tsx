import { connection } from 'next/server';
import { Calendar, CheckCircle2, Clock, Compass, Lock, Users } from 'lucide-react';
import { AspectRatio, Badge, Box, Container, Grid, GridCol, Overlay, Stack, Text, Title } from '@mantine/core';
import {
    getCurrentUserProfileAction,
    getLatestPastTrip,
    getParticipantTripGroupsAction,
    getReisSiteSettings,
    getTripParticipantsCount,
    getUpcomingTrips,
    getUserTripSelectedActivities,
    getUserTripSignup,
} from '@/server/queries/reis/public-reis.queries';
import { getDocumenten } from '@/server/queries/website/public-website.queries';
import { ReisFormIsland } from '@/components/islands/reis/ReisFormIsland';
import { ReisInfoIsland } from '@/components/islands/reis/ReisInfoIsland';
import type { ReisPrefillUser } from '@/components/islands/reis/ReisRegistrationForm';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import type { TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';
import { formatDate } from '@/shared/lib/utils/date';
import { resolveReisPageState, resolveTripCrewDiscountDisplay, type ReisPageState } from '@/lib/reis';
import MediaAsset from '@/components/ui/media/MediaAsset';

export const metadata = {
    title: 'Reis | Salve Mundi',
    description: 'Schrijf je in voor de studiereis van Salve Mundi.',
};

function getHeroBadge(
    state: ReisPageState,
    isWaitingForDate: boolean
): { label: string; color: 'brand' | 'accent' | 'success'; icon: React.ReactNode } {
    switch (state) {
        case 'signed_up':
            return { label: 'Je bent ingeschreven', color: 'success', icon: <CheckCircle2 size={14} /> };
        case 'full_waitlist':
            return { label: 'Vol (wachtlijst open)', color: 'accent', icon: <Users size={14} /> };
        case 'open':
            return { label: 'Inschrijving open', color: 'success', icon: <Compass size={14} /> };
        case 'closed':
            return isWaitingForDate
                ? { label: 'Binnenkort open', color: 'brand', icon: <Clock size={14} /> }
                : { label: 'Inschrijving gesloten', color: 'accent', icon: <Lock size={14} /> };
        case 'no_trip':
            return { label: 'Reiscommissie', color: 'brand', icon: <Calendar size={14} /> };
    }
}

export default async function ReisPage() {
    await connection();

    const [trips, siteSettings, session, documents] = await Promise.all([
        getUpcomingTrips(),
        getReisSiteSettings(),
        getEnrichedSession(),
        getDocumenten(),
    ]);

    const isReisEnabled = siteSettings?.show ?? true;
    const reisDisabledMessage =
        siteSettings?.disabled_message || 'De inschrijvingen voor de reis zijn momenteel gesloten.';
    const nextTrip = trips.length > 0 ? trips[0] : null;

    let participantsCount = 0;
    let userSignup: TripSignup | null = null;
    let currentUserProfile: ReisPrefillUser | null = null;
    let userGroupsData: ParticipantTripGroupsData | null = null;
    let selectedActivities: TripActivity[] = [];

    if (nextTrip) {
        const [count, signup, profileResult] = await Promise.all([
            getTripParticipantsCount(nextTrip.id),
            getUserTripSignup(nextTrip.id),
            session?.user ? getCurrentUserProfileAction() : Promise.resolve(null),
        ]);

        participantsCount = count;
        userSignup = signup;

        if (userSignup) {
            const [groupsRes, activities] = await Promise.all([
                userSignup.deposit_paid === true &&
                userSignup.status !== 'cancelled' &&
                userSignup.status !== 'waitlist'
                    ? getParticipantTripGroupsAction(userSignup.id)
                    : Promise.resolve(null),
                getUserTripSelectedActivities(userSignup.id, nextTrip.id),
            ]);

            if (groupsRes?.success) {
                userGroupsData = groupsRes.data;
            }
            selectedActivities = activities;
        }

        if (profileResult?.success) {
            currentUserProfile = {
                first_name: profileResult.data.first_name,
                last_name: profileResult.data.last_name,
                email: profileResult.data.email,
                phone_number: profileResult.data.phone_number,
                date_of_birth: profileResult.data.date_of_birth
                    ? String(profileResult.data.date_of_birth)
                    : null,
            };
        } else if (session?.user) {
            currentUserProfile = {
                first_name: session.user.first_name,
                last_name: session.user.last_name,
                email: session.user.email,
                phone_number: session.user.phone_number,
                date_of_birth: session.user.date_of_birth,
            };
        }
    }

    const now = new Date();
    const { state: pageState, canSignUp, spotsLeft, isWaitingForDate } = resolveReisPageState({
        nextTrip,
        isReisEnabled,
        participantsCount,
        userSignup,
        now,
    });

    const registrationStartDate = nextTrip?.registration_start_date
        ? new Date(nextTrip.registration_start_date)
        : null;

    const registrationStartText = !isReisEnabled
        ? reisDisabledMessage
        : nextTrip?.allow_final_payments
            ? 'De inschrijvingen zijn gesloten omdat de betalingsfase is begonnen.'
            : !canSignUp
                ? isWaitingForDate && registrationStartDate
                    ? `Inschrijving opent op ${formatDate(registrationStartDate, 'd MMMM yyyy HH:mm')}`
                    : 'De inschrijvingen voor deze reis zijn momenteel gesloten.'
                : 'Inschrijving geopend';

    const reisvoorwaardenDoc = documents.find(
        (doc) =>
            doc.category?.toLowerCase() === 'reis' ||
            doc.title.toLowerCase().includes('reisvoorwaarde') ||
            doc.title.toLowerCase().includes('reisvoorwaarden')
    );
    const termsFileUrl = reisvoorwaardenDoc?.file ? `/api/assets/${reisvoorwaardenDoc.file}` : null;

    const pastTrip = !nextTrip ? await getLatestPastTrip() : null;
    const displayTrip = nextTrip || pastTrip;
    const isPastDisplay = !nextTrip && Boolean(pastTrip);
    const crewDiscountDisplay = resolveTripCrewDiscountDisplay({
        isLoggedIn: Boolean(session?.user),
        committees: session?.user.committees,
        crewDiscount: displayTrip?.crew_discount,
    });

    const heroBadge = getHeroBadge(pageState, isWaitingForDate);
    const heroTitle = nextTrip?.name || (pastTrip ? 'Salve Mundi Reis' : 'Reis');
    const heroSubtitle = nextTrip
        ? nextTrip.is_bus_trip
            ? 'Georganiseerd door de Reiscommissie (busreis)'
            : 'Georganiseerd door de Reiscommissie'
        : 'De jaarlijkse reis van SV Salve Mundi';

    return (
        <PublicPageShell>
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    {displayTrip?.image ? (
                        <AspectRatio
                            ratio={16 / 9}
                            w="100%"
                            mih={220}
                            mah={{ base: 280, sm: 400, md: 500 }}
                            style={{ overflow: 'hidden', borderRadius: 'var(--mantine-radius-lg)' }}
                        >
                            <Box pos="relative" w="100%" h="100%">
                                <MediaAsset
                                    asset={displayTrip.image}
                                    alt={displayTrip.name || 'Salve Mundi Reis'}
                                    fill
                                    sizes="(max-width: 1280px) 100vw, 1280px"
                                    priority
                                    objectFit="cover"
                                />
                                <Overlay
                                    gradient="linear-gradient(180deg, rgba(20, 12, 24, 0.2) 0%, rgba(20, 12, 24, 0.82) 100%)"
                                    opacity={1}
                                    zIndex={1}
                                />
                                <Box
                                    pos="absolute"
                                    bottom={0}
                                    left={0}
                                    right={0}
                                    p={{ base: 'md', sm: 'lg', md: 'xl' }}
                                    style={{ zIndex: 2 }}
                                >
                                    <Stack gap="xs" maw={760}>
                                        <Box>
                                            <Badge size="lg" color={heroBadge.color} leftSection={heroBadge.icon}>
                                                {heroBadge.label}
                                            </Badge>
                                        </Box>
                                        <Title order={1} fz={{ base: '1.875rem', md: '3.25rem' }} lh={1.1} c="white">
                                            {heroTitle}
                                        </Title>
                                        <Text size="md" c="white" style={{ opacity: 0.9 }}>
                                            {heroSubtitle}
                                        </Text>
                                    </Stack>
                                </Box>
                            </Box>
                        </AspectRatio>
                    ) : (
                        <Stack gap="xs">
                            <Box>
                                <Badge size="lg" color={heroBadge.color} variant="light" leftSection={heroBadge.icon}>
                                    {heroBadge.label}
                                </Badge>
                            </Box>
                            <Title order={1} fz={{ base: '2rem', md: '3rem' }} lh={1.1} c="brand">
                                {heroTitle}
                            </Title>
                            <Text size="md" c="dimmed">
                                {heroSubtitle}
                            </Text>
                        </Stack>
                    )}

                    <Grid gap="xl" align="flex-start">
                        <GridCol span={{ base: 12, lg: 7 }}>
                            <ReisInfoIsland
                                trip={displayTrip}
                                participantsCount={participantsCount}
                                isPast={isPastDisplay}
                                crewDiscountDisplay={crewDiscountDisplay}
                            />
                        </GridCol>

                        <GridCol
                            span={{ base: 12, lg: 5 }}
                            order={{ base: pageState === 'signed_up' || pageState === 'no_trip' ? -1 : 0, lg: 0 }}
                            style={{
                                position: 'sticky',
                                top: 'calc(var(--header-total-height, 80px) + var(--mantine-spacing-lg))',
                            }}
                        >
                            <ReisFormIsland
                                pageState={pageState}
                                isWaitingForDate={isWaitingForDate}
                                nextTrip={nextTrip}
                                userSignup={userSignup}
                                registrationStartText={registrationStartText}
                                participantsCount={participantsCount}
                                spotsLeft={spotsLeft}
                                initialUser={currentUserProfile}
                                termsFileUrl={termsFileUrl}
                                groupsData={userGroupsData}
                                selectedActivities={selectedActivities}
                            />
                        </GridCol>
                    </Grid>
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
