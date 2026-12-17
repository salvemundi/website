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
import { HeroCtaCard } from './HeroCtaCard';

const HeroCarousel = dynamic(() => import('./HeroCarousel').then(mod => mod.HeroCarousel));

interface HeroIslandProps {
    banners?: HeroBanner[];
    activiteiten?: Activiteit[];
    initialIsAuthenticated?: boolean;
}

export function HeroIsland({ banners = [], activiteiten = [], initialIsAuthenticated = false }: HeroIslandProps) {
    const slideUrls = banners.length
        ? [...banners]
            .sort((a, b) => a.display_order - b.display_order)
            .map((b) => getImageUrl(b.afbeelding_id))
        : [getImageUrl(null)];

    const now = new Date();
    const nextEventRow: Activiteit | null = activiteiten
        .filter((a) => !isActivityPast(a, now))
        .sort((a, b) => getActivityStartTimestamp(a) - getActivityStartTimestamp(b))
        .at(0) ?? null;

    const startTime = formatTime(nextEventRow?.event_time);
    const endTime = formatTime(nextEventRow?.event_time_end);
    const nextEventTimeRange = startTime ? (endTime ? `${startTime} - ${endTime}` : startTime) : null;

    const nextEvent = nextEventRow
        ? {
            name: nextEventRow.name,
            custom_url: nextEventRow.custom_url,
            event_date: nextEventRow.event_date,
            event_date_end: nextEventRow.event_date_end,
            timeRange: nextEventTimeRange,
        }
        : null;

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

                        <HeroCtaCard nextEvent={nextEvent} initialIsAuthenticated={initialIsAuthenticated} />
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
