import React from 'react';
import Link from '@/components/ui/Link';
import { Calendar, ChevronRight, Clock } from 'lucide-react';
import dynamic from 'next/dynamic';
import {
    Anchor,
    AspectRatio,
    Card,
    Container,
    Grid,
    GridCol,
    Group,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import type { HeroBanner } from '@salvemundi/validations/schema/home.zod';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';
import { getImageUrl } from '@/lib/utils/image-utils';
import { formatDateRange, getActivityStartTimestamp, isActivityPast } from '@/shared/lib/utils/date';
import { formatTime } from '@/shared/lib/activity-utils';
import { getActivityUrl } from '@/shared/lib/utils/activity';
import { type ExtendedSession } from '@/types/auth';

const HeroCarousel = dynamic(() => import('./HeroCarousel').then(mod => mod.HeroCarousel));

interface HeroIslandProps {
    banners?: HeroBanner[];
    activiteiten?: Activiteit[];
    initialSession?: ExtendedSession | null;
}

export function HeroIsland({ banners = [], activiteiten = [], initialSession }: HeroIslandProps) {
    const isAuthenticated = !!initialSession?.user;

    const slideUrls = banners.length
        ? [...banners]
            .sort((a, b) => a.display_order - b.display_order)
            .map((b) => getImageUrl(b.afbeelding_id))
        : [getImageUrl(null)];

    const now = new Date();
    const nextEvent: Activiteit | null = activiteiten
        .filter((a) => !isActivityPast(a, now))
        .sort((a, b) => getActivityStartTimestamp(a) - getActivityStartTimestamp(b))
        .at(0) ?? null;

    const startTime = formatTime(nextEvent?.event_time);
    const endTime = formatTime(nextEvent?.event_time_end);
    const nextEventTimeRange = startTime ? (endTime ? `${startTime} - ${endTime}` : startTime) : null;

    const showMembershipLink = !isAuthenticated;

    return (
        <Container component="section" id="home">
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

                        {showMembershipLink ? (
                            <Anchor component={Link} href="/lidmaatschap" underline="never">
                                <Card>
                                    <Group justify="space-between" wrap="nowrap" gap="md">
                                        <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
                                            <Text size="xs" fw={700} c="brand" tt="uppercase">Word lid</Text>
                                            <Text size="lg" fw={700} lineClamp={2}>Sluit je aan bij Salve Mundi</Text>
                                            <Text size="sm" c="dimmed">Ontdek alle voordelen van een lidmaatschap!</Text>
                                        </Stack>
                                        <ThemeIcon size="lg" style={{ flexShrink: 0 }}>
                                            <ChevronRight size={20} />
                                        </ThemeIcon>
                                    </Group>
                                </Card>
                            </Anchor>
                        ) : nextEvent ? (
                            <Anchor
                                component={Link}
                                href={getActivityUrl({ name: nextEvent.name || '', custom_url: nextEvent.custom_url })}
                                underline="never"
                            >
                                <Card>
                                    <Group justify="space-between" wrap="nowrap" gap="md">
                                        <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
                                            <Text size="xs" fw={700} c="brand" tt="uppercase">Volgende activiteit</Text>
                                            <Text size="lg" fw={700} lineClamp={2}>
                                                {nextEvent.name}
                                            </Text>
                                            <Group gap="md" wrap="wrap">
                                                <Group gap={6} wrap="nowrap">
                                                    <Text span c="brand" lh={1}>
                                                        <Calendar size={14} />
                                                    </Text>
                                                    <Text size="sm" c="dimmed">
                                                        {formatDateRange(nextEvent.event_date, nextEvent.event_date_end)}
                                                    </Text>
                                                </Group>
                                                {nextEventTimeRange && (
                                                    <Group gap={6} wrap="nowrap">
                                                        <Text span c="brand" lh={1}>
                                                            <Clock size={14} />
                                                        </Text>
                                                        <Text size="sm" c="dimmed">
                                                            {nextEventTimeRange}
                                                        </Text>
                                                    </Group>
                                                )}
                                            </Group>
                                        </Stack>
                                        <ThemeIcon size="lg" style={{ flexShrink: 0 }}>
                                            <ChevronRight size={20} />
                                        </ThemeIcon>
                                    </Group>
                                </Card>
                            </Anchor>
                        ) : (
                            <Card>
                                <Stack gap={4}>
                                    <Text size="xs" fw={700} c="brand" tt="uppercase">Volgende activiteit</Text>
                                    <Text size="lg" fw={700}>Binnenkort meer activiteiten</Text>
                                    <Text size="sm" c="dimmed">Check regelmatig onze agenda.</Text>
                                </Stack>
                            </Card>
                        )}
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
