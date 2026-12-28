'use client';

import { useMemo, useState } from 'react';
import { Button, Card, Center, SimpleGrid, Stack, Text } from '@mantine/core';
import { stripHtml } from '@/shared/lib/text';
import ActiviteitCard from './ActiviteitCard';
import { isActivityPast } from '@/shared/lib/utils/date';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { isActiveMember } from '@salvemundi/validations/client';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';

const PAST_ACTIVITIES_PAGE_SIZE = 12;

interface ActiviteitListProps {
    events: (Activiteit & { is_signed_up?: boolean })[];
    onEventClick: (event: Activiteit) => void;
    variant?: 'list' | 'grid';
    serverTime?: string;
}

export default function ActiviteitList({ events, onEventClick, variant = 'list', serverTime }: ActiviteitListProps) {
    const { user } = useAuth();
    const isMember = isActiveMember(user);
    const [visiblePastCount, setVisiblePastCount] = useState<number>(PAST_ACTIVITIES_PAGE_SIZE);

    const referenceDate = useMemo(
        () => (serverTime ? new Date(serverTime) : undefined),
        [serverTime]
    );

    const { visibleEvents, remainingPastCount } = useMemo(() => {
        const firstPastIndex = events.findIndex((event) => isActivityPast(event, referenceDate));
        if (firstPastIndex === -1) {
            return { visibleEvents: events, remainingPastCount: 0 };
        }

        const maxVisible = firstPastIndex + visiblePastCount;
        const sliced = events.slice(0, maxVisible);
        return {
            visibleEvents: sliced,
            remainingPastCount: Math.max(0, events.length - sliced.length),
        };
    }, [events, referenceDate, visiblePastCount]);

    if (events.length === 0) {
        return (
            <Card padding="xl" shadow="sm" ta="center">
                <Text c="dimmed">Geen activiteiten gevonden.</Text>
            </Card>
        );
    }

    const loadMoreControl = remainingPastCount > 0 ? (
        <Center pt="sm">
            <Button
                type="button"
                variant="default"
                onClick={() => setVisiblePastCount((prev) => prev + PAST_ACTIVITIES_PAGE_SIZE)}
            >
                {`Toon meer activiteiten (${remainingPastCount} resterend)`}
            </Button>
        </Center>
    ) : null;

    if (variant === 'grid') {
        return (
            <Stack gap="lg">
                <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
                    {visibleEvents.map((event) => {
                        const isFull = event.max_sign_ups !== null && (event.signup_count ?? 0) >= event.max_sign_ups;
                        return (
                            <ActiviteitCard
                                key={event.id}
                                id={event.id}
                                title={event.name}
                                description={stripHtml(event.description || '')}
                                short_description={event.short_description}
                                date={event.event_date}
                                endDate={event.event_date_end ?? undefined}
                                startTime={event.event_time ?? undefined}
                                endTime={event.event_time_end ?? undefined}
                                location={event.location ?? undefined}
                                price={isMember ? event.price_members : event.price_non_members}
                                priceMembers={event.price_members}
                                priceNonMembers={event.price_non_members}
                                signupCount={event.signup_count}
                                maxSignUps={event.max_sign_ups}
                                showSignupCounter={event.show_signup_counter}
                                thresholdType={event.signup_counter_threshold_type}
                                thresholdValue={event.signup_counter_threshold_value}
                                image={event.afbeelding_id ?? undefined}
                                isPast={isActivityPast(event, referenceDate)}
                                serverTime={serverTime}
                                isSignedUp={event.is_signed_up}
                                isFull={isFull}
                                variant="grid"
                                committeeName={event.committee_name ?? undefined}
                                contact={event.contact ?? undefined}
                                registrationDeadline={event.registration_deadline ?? undefined}
                                onlyMembers={event.only_members}
                                onShowDetails={() => onEventClick(event)}
                                onSignup={() => onEventClick(event)}
                            />
                        );
                    })}
                </SimpleGrid>
                {loadMoreControl}
            </Stack>
        );
    }

    return (
        <Stack gap="md">
            {visibleEvents.map((event) => {
                const isFull = event.max_sign_ups !== null && (event.signup_count ?? 0) >= event.max_sign_ups;
                return (
                    <ActiviteitCard
                        key={event.id}
                        id={event.id}
                        title={event.name}
                        description={stripHtml(event.description || '')}
                        short_description={event.short_description}
                        date={event.event_date}
                        endDate={event.event_date_end ?? undefined}
                        startTime={event.event_time ?? undefined}
                        endTime={event.event_time_end ?? undefined}
                        location={event.location ?? undefined}
                        price={isMember ? event.price_members : event.price_non_members}
                        priceMembers={event.price_members}
                        priceNonMembers={event.price_non_members}
                        signupCount={event.signup_count}
                        maxSignUps={event.max_sign_ups}
                        showSignupCounter={event.show_signup_counter}
                        thresholdType={event.signup_counter_threshold_type}
                        thresholdValue={event.signup_counter_threshold_value}
                        image={event.afbeelding_id ?? undefined}
                        isPast={isActivityPast(event, referenceDate)}
                        serverTime={serverTime}
                        isSignedUp={event.is_signed_up}
                        isFull={isFull}
                        variant="list"
                        committeeName={event.committee_name ?? undefined}
                        contact={event.contact ?? undefined}
                        registrationDeadline={event.registration_deadline ?? undefined}
                        onlyMembers={event.only_members}
                        onShowDetails={() => onEventClick(event)}
                        onSignup={() => onEventClick(event)}
                    />
                );
            })}
            {loadMoreControl}
        </Stack>
    );
}
