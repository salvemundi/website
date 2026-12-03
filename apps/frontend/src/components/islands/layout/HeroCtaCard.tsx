'use client';

import Link from '@/components/ui/Link';
import { Calendar, ChevronRight, Clock } from 'lucide-react';
import { Anchor, Card, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { formatDateRange } from '@/shared/lib/utils/date';
import { getActivityUrl } from '@/shared/lib/utils/activity';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';

export type HeroNextEvent = Pick<Activiteit, 'name' | 'custom_url' | 'event_date' | 'event_date_end'> & {
    timeRange: string | null;
};

interface HeroCtaCardProps {
    nextEvent: HeroNextEvent | null;
    initialIsAuthenticated?: boolean;
}

export function HeroCtaCard({ nextEvent, initialIsAuthenticated = false }: HeroCtaCardProps) {
    const { isAuthenticated: clientIsAuthenticated, isPending } = useAuth();
    const isAuthenticated = isPending ? initialIsAuthenticated : clientIsAuthenticated;

    if (!isAuthenticated) {
        return (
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
                            <Group gap="md" wrap="wrap">
                                <Group gap={6} wrap="nowrap">
                                    <Text span c="brand" lh={1}>
                                        <Calendar size={14} />
                                    </Text>
                                    <Text size="sm" c="dimmed">
                                        {formatDateRange(nextEvent.event_date, nextEvent.event_date_end)}
                                    </Text>
                                </Group>
                                {nextEvent.timeRange && (
                                    <Group gap={6} wrap="nowrap">
                                        <Text span c="brand" lh={1}>
                                            <Clock size={14} />
                                        </Text>
                                        <Text size="sm" c="dimmed">
                                            {nextEvent.timeRange}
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
