'use client';

import { useMemo } from 'react';
import { Center } from '@mantine/core';
import FlipClock from './FlipClock';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';
import { getActivityUrl } from '@/shared/lib/utils/activity';

export type BannerEventSummary = Pick<Activiteit, 'name' | 'event_date' | 'event_time' | 'custom_url'>;

interface ActivitiesBannerIslandProps {
    events?: Activiteit[];
    nextEvent?: BannerEventSummary | null;
    serverTime?: string;
}

export default function ActivitiesBannerIsland({ events = [], nextEvent, serverTime }: ActivitiesBannerIslandProps) {
    const upcomingEvent = useMemo(() => {
        if (nextEvent !== undefined) return nextEvent;
        if (events.length === 0) return null;

        const now = serverTime ? new Date(serverTime) : new Date();

        const getEventTime = (e: Activiteit) => {
            const datePart = e.event_date.split('T')[0];
            return e.event_time
                ? new Date(`${datePart}T${e.event_time}`).getTime()
                : new Date(e.event_date).getTime();
        };

        const upcoming = [...events]
            .filter(e => getEventTime(e) >= now.getTime())
            .sort((a, b) => getEventTime(a) - getEventTime(b));

        return upcoming.length > 0 ? upcoming[0] : null;
    }, [events, nextEvent, serverTime]);

    if (!upcomingEvent) return null;

    const datePart = upcomingEvent.event_date.split('T')[0];
    return (
        <Center pos="relative" w="100%" py="md" style={{ containerType: 'inline-size' }}>
            <FlipClock
                targetDate={upcomingEvent.event_time
                    ? `${datePart}T${upcomingEvent.event_time}`
                    : upcomingEvent.event_date
                }
                title={upcomingEvent.name}
                href={getActivityUrl({ name: upcomingEvent.name || '', custom_url: upcomingEvent.custom_url })}
                serverTime={serverTime}
            />
        </Center>
    );
}
