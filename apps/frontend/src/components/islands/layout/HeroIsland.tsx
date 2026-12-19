import dynamic from 'next/dynamic';
import {
    AspectRatio,
    Card,
    Container,
    Grid,
    GridCol,
    Stack,
    Text,
    Title,
} from '@mantine/core';
import type { HeroBanner } from '@salvemundi/validations/schema/home.zod';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';
import { getImageUrl } from '@/lib/utils/image-utils';
import { getActivityStartTimestamp, isActivityPast } from '@/shared/lib/utils/date';
import { formatTime } from '@/shared/lib/activity-utils';
import {
    resolveHeroGuestState,
    type HeroActivityCandidate,
    type PublicIntroStatus,
} from '@/shared/lib/conversion-ux';
import { HeroCtaCard, type HeroGuestCardData, type HeroNextEvent } from './HeroCtaCard';

const HeroCarousel = dynamic(() => import('./HeroCarousel').then(mod => mod.HeroCarousel));

interface HeroIslandProps {
    banners?: HeroBanner[];
    activiteiten?: Activiteit[];
    introStatus?: PublicIntroStatus;
    initialIsAuthenticated?: boolean;
}

const DEFAULT_INTRO_STATUS: PublicIntroStatus = {
    studentSignupsOpen: false,
    signupCount: 0,
    startDate: null,
};

function toHeroNextEvent(
    activity: Pick<HeroActivityCandidate, 'name' | 'custom_url' | 'event_date' | 'event_date_end' | 'event_time' | 'event_time_end'>
): HeroNextEvent {
    const startTime = formatTime(activity.event_time);
    const endTime = formatTime(activity.event_time_end);
    const timeRange = startTime ? (endTime ? `${startTime} - ${endTime}` : startTime) : null;

    return {
        name: activity.name,
        custom_url: activity.custom_url ?? null,
        event_date: activity.event_date,
        event_date_end: activity.event_date_end ?? null,
        timeRange,
    };
}

export function HeroIsland({
    banners = [],
    activiteiten = [],
    introStatus = DEFAULT_INTRO_STATUS,
    initialIsAuthenticated = false,
}: HeroIslandProps) {
    const slideUrls = banners.length
        ? [...banners]
            .sort((a, b) => a.display_order - b.display_order)
            .map((b) => getImageUrl(b.afbeelding_id))
        : [getImageUrl(null)];

    const now = new Date();
    const sortedUpcoming = activiteiten
        .filter((a) => !isActivityPast(a, now))
        .sort((a, b) => getActivityStartTimestamp(a) - getActivityStartTimestamp(b));

    const nextEventRow: Activiteit | null = sortedUpcoming.at(0) ?? null;
    const nextEvent = nextEventRow ? toHeroNextEvent(nextEventRow) : null;

    const guestResolution = resolveHeroGuestState({
        intro: introStatus,
        upcomingEvents: sortedUpcoming,
        now,
    });

    const guestData: HeroGuestCardData =
        guestResolution.mode === 'activity'
            ? {
                mode: 'activity',
                activity: toHeroNextEvent(guestResolution.activity),
                discount: guestResolution.discount,
                socialProof: guestResolution.socialProof,
                hasSkippedEarlierEvent: guestResolution.hasSkippedEarlierEvent,
            }
            : guestResolution;

    return (
        <Container component="section" id="home" py={0}>
            <Grid gap="xl" align="center">
                <GridCol span={{ base: 12, md: 7 }}>
                    <Stack gap="xl">
                        <Stack gap="md">
                            <Title order={1} fz={{ base: '2rem', sm: '2.75rem', md: '4rem' }} lh={1.1}>
                                <Text span inherit display="block">Studievereniging</Text>
                                <Text span inherit c="brand" display="block">Salve Mundi</Text>
                            </Title>
                            <Text fz={{ base: 'md', md: 'lg' }} c="dimmed" maw={560}>
                                Dé studievereniging voor Fontys-ICT-studenten in Eindhoven. Ontmoet nieuwe mensen, bouw aan je netwerk en maak het meeste van je studententijd.
                            </Text>
                        </Stack>

                        <HeroCtaCard
                            nextEvent={nextEvent}
                            guestData={guestData}
                            initialIsAuthenticated={initialIsAuthenticated}
                        />
                    </Stack>
                </GridCol>

                <GridCol span={{ base: 12, md: 5 }}>
                    <Card p={0} style={{ overflow: 'hidden' }}>
                        <AspectRatio ratio={3 / 2}>
                            <HeroCarousel slideUrls={slideUrls} />
                        </AspectRatio>
                    </Card>
                </GridCol>
            </Grid>
        </Container>
    );
}
