'use client';

import Link from '@/components/ui/Link';
import { Calendar, ChevronRight, Clock, Users } from 'lucide-react';
import { Anchor, Button, Card, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { isActiveMember } from '@salvemundi/validations/client';
import { formatDate, formatDateRange } from '@/shared/lib/utils/date';
import { getActivityUrl } from '@/shared/lib/utils/activity';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';
import type { MemberDiscountInfo } from '@/shared/lib/conversion-ux';

export type HeroNextEvent = Pick<Activiteit, 'name' | 'custom_url' | 'event_date' | 'event_date_end'> & {
    timeRange: string | null;
};

export type HeroGuestCardData =
    | {
        mode: 'intro';
        startDate: string | null;
        daysUntilStart: number | null;
        signupCountLabel: string | null;
    }
    | {
        mode: 'activity';
        activity: HeroNextEvent;
        discount: MemberDiscountInfo | null;
        socialProof: string | null;
        hasSkippedEarlierEvent: boolean;
    }
    | {
        mode: 'fallback';
    };

interface HeroCtaCardProps {
    nextEvent: HeroNextEvent | null;
    guestData?: HeroGuestCardData;
    initialIsAuthenticated?: boolean;
}

function formatIntroCountdown(startDate: string | null, daysUntilStart: number | null): string | null {
    if (!startDate) return null;
    const formattedDate = formatDate(startDate, 'd MMMM yyyy');
    if (daysUntilStart === null) return `Start ${formattedDate}`;
    if (daysUntilStart === 0) return `Start vandaag (${formattedDate})`;
    if (daysUntilStart === 1) return `Start morgen (${formattedDate})`;
    return `Start ${formattedDate} · nog ${daysUntilStart} dagen`;
}

function HeroEventMeta({
    event,
    socialProof,
}: {
    event: HeroNextEvent;
    socialProof?: string | null;
}) {
    return (
        <Group gap="md" wrap="wrap">
            <Group gap={6} wrap="nowrap">
                <Text span c="brand" lh={1}>
                    <Calendar size={14} />
                </Text>
                <Text size="sm" c="dimmed">
                    {formatDateRange(event.event_date, event.event_date_end)}
                </Text>
            </Group>
            {event.timeRange && (
                <Group gap={6} wrap="nowrap">
                    <Text span c="brand" lh={1}>
                        <Clock size={14} />
                    </Text>
                    <Text size="sm" c="dimmed">
                        {event.timeRange}
                    </Text>
                </Group>
            )}
            {socialProof && (
                <Group gap={6} wrap="nowrap">
                    <Text span c="brand" lh={1}>
                        <Users size={14} />
                    </Text>
                    <Text size="sm" c="dimmed">
                        {socialProof}
                    </Text>
                </Group>
            )}
        </Group>
    );
}

export function HeroCtaCard({
    nextEvent,
    guestData = { mode: 'fallback' },
    initialIsAuthenticated = false,
}: HeroCtaCardProps) {
    const { isAuthenticated: clientIsAuthenticated, isPending, user } = useAuth();
    const isAuthenticated = isPending ? initialIsAuthenticated : clientIsAuthenticated;
    const hideMemberDiscount = isActiveMember(user);

    if (!isAuthenticated) {
        if (guestData.mode === 'intro') {
            const countdownLabel = formatIntroCountdown(guestData.startDate, guestData.daysUntilStart);

            return (
                <Card>
                    <Stack gap="sm">
                        <Stack gap={4}>
                            <Text size="xs" fw={700} c="brand" tt="uppercase">
                                Fontys ICT Intro
                            </Text>
                            <Text size="lg" fw={700}>
                                Start je studie met de Intro
                            </Text>
                            <Text size="sm" c="dimmed">
                                Leer direct je studiegenoten, Eindhoven en Salve Mundi kennen.
                            </Text>
                        </Stack>

                        {(countdownLabel || guestData.signupCountLabel) && (
                            <Group gap="md" wrap="wrap">
                                {countdownLabel && (
                                    <Group gap={6} wrap="nowrap">
                                        <Text span c="brand" lh={1}>
                                            <Calendar size={14} />
                                        </Text>
                                        <Text size="sm" c="dimmed">
                                            {countdownLabel}
                                        </Text>
                                    </Group>
                                )}
                                {guestData.signupCountLabel && (
                                    <Group gap={6} wrap="nowrap">
                                        <Text span c="brand" lh={1}>
                                            <Users size={14} />
                                        </Text>
                                        <Text size="sm" fw={600} c="brand">
                                            {guestData.signupCountLabel}
                                        </Text>
                                    </Group>
                                )}
                            </Group>
                        )}

                        <Group gap="sm" wrap="wrap">
                            <Button
                                component={Link}
                                href="/intro"
                                variant="filled"
                                color="brand"
                                rightSection={<ChevronRight size={16} />}
                            >
                                Aanmelden voor de Intro
                            </Button>
                            <Button
                                component={Link}
                                href="/lidmaatschap"
                                variant="outline"
                            >
                                Word lid (€20/jr)
                            </Button>
                        </Group>
                    </Stack>
                </Card>
            );
        }

        if (guestData.mode === 'activity') {
            const activityHref = getActivityUrl({
                name: guestData.activity.name || '',
                custom_url: guestData.activity.custom_url,
            });

            return (
                <Card>
                    <Stack gap="sm">
                        <Stack gap={4}>
                            <Text size="xs" fw={700} c="brand" tt="uppercase">
                                {guestData.hasSkippedEarlierEvent
                                    ? 'Eerstvolgende openbare activiteit'
                                    : 'Eerstvolgende activiteit'}
                            </Text>
                            <Text size="lg" fw={700} lineClamp={2}>
                                {guestData.activity.name}
                            </Text>
                            <HeroEventMeta event={guestData.activity} socialProof={guestData.socialProof} />
                            {guestData.discount && !hideMemberDiscount && (
                                <Text size="sm" fw={600} c="success">
                                    {guestData.discount.label} ({guestData.discount.priceComparisonLabel})
                                </Text>
                            )}
                        </Stack>

                        <Group gap="sm" wrap="wrap">
                            <Button
                                component={Link}
                                href={activityHref}
                                variant="filled"
                                color="brand"
                                rightSection={<ChevronRight size={16} />}
                            >
                                Bekijk activiteit
                            </Button>
                            <Button
                                component={Link}
                                href="/lidmaatschap"
                                variant="outline"
                            >
                                Word lid (€20/jr)
                            </Button>
                        </Group>
                    </Stack>
                </Card>
            );
        }

        return (
            <Card>
                <Stack gap="sm">
                    <Stack gap={4}>
                        <Text size="xs" fw={700} c="brand" tt="uppercase">
                            Word lid
                        </Text>
                        <Text size="lg" fw={700}>
                            Sluit je aan bij Salve Mundi
                        </Text>
                        <Text size="sm" c="dimmed">
                            Voor €20 per jaar krijg je ledenkorting op borrels, workshops en activiteiten bij Fontys ICT.
                        </Text>
                    </Stack>

                    <Group gap="sm" wrap="wrap">
                        <Button
                            component={Link}
                            href="/lidmaatschap"
                            variant="filled"
                            color="brand"
                            rightSection={<ChevronRight size={16} />}
                        >
                            Word lid (€20/jr)
                        </Button>
                        <Button
                            component={Link}
                            href="/activiteiten"
                            variant="outline"
                        >
                            Bekijk activiteiten
                        </Button>
                    </Group>
                </Stack>
            </Card>
        );
    }

    if (nextEvent) {
        return (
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
                            <HeroEventMeta event={nextEvent} />
                        </Stack>
                        <ThemeIcon size="lg" style={{ flexShrink: 0 }}>
                            <ChevronRight size={20} />
                        </ThemeIcon>
                    </Group>
                </Card>
            </Anchor>
        );
    }

    return (
        <Card>
            <Stack gap={4}>
                <Text size="xs" fw={700} c="brand" tt="uppercase">Volgende activiteit</Text>
                <Text size="lg" fw={700}>Binnenkort meer activiteiten</Text>
                <Text size="sm" c="dimmed">Check regelmatig onze agenda.</Text>
            </Stack>
        </Card>
    );
}
