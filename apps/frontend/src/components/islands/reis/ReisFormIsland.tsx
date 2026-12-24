'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    ArrowDown,
    Calendar,
    CheckCircle2,
    Clock,
    Compass,
    Lock,
    RefreshCcw,
    Users,
} from 'lucide-react';
import {
    ActionIcon,
    Badge,
    Box,
    Button,
    Card,
    Group,
    Paper,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import type { Trip, TripActivity } from '@salvemundi/validations/schema/beheer-trip.zod';
import type { TripSignup } from '@salvemundi/validations/schema/trip.zod';
import type { ParticipantTripGroupsData } from '@/server/internal/reis/reis-participant-groups';
import { authClient } from '@/lib/auth';
import type { ReisPageState } from '@/lib/reis';
import { ReisSignupStatus } from './ReisSignupStatus';
import { ReisRegistrationForm, type ReisPrefillUser } from './ReisRegistrationForm';

interface ReisFormIslandProps {
    pageState: ReisPageState;
    isWaitingForDate: boolean;
    nextTrip: Trip | null;
    userSignup: TripSignup | null;
    registrationStartText: string;
    participantsCount: number;
    spotsLeft: number | null;
    initialUser: ReisPrefillUser | null;
    termsFileUrl?: string | null;
    groupsData?: ParticipantTripGroupsData | null;
    selectedActivities?: TripActivity[];
}

function getStateHeaderMeta(
    pageState: ReisPageState,
    isWaitingForDate: boolean
): {
    title: string;
    badgeLabel: string;
    badgeColor: 'brand' | 'accent' | 'success' | 'error';
    icon: React.ReactNode;
} {
    switch (pageState) {
        case 'no_trip':
            return {
                title: 'Geen actieve reis',
                badgeLabel: 'Niet gepland',
                badgeColor: 'brand',
                icon: <Calendar size={14} />,
            };
        case 'closed':
            return {
                title: isWaitingForDate ? 'Binnenkort open' : 'Inschrijving gesloten',
                badgeLabel: isWaitingForDate ? 'Binnenkort' : 'Gesloten',
                badgeColor: isWaitingForDate ? 'brand' : 'accent',
                icon: isWaitingForDate ? <Clock size={14} /> : <Lock size={14} />,
            };
        case 'full_waitlist':
            return {
                title: 'Wachtlijst open',
                badgeLabel: 'Vol (wachtlijst)',
                badgeColor: 'accent',
                icon: <Users size={14} />,
            };
        case 'signed_up':
            return {
                title: 'Jouw inschrijving',
                badgeLabel: 'Ingeschreven',
                badgeColor: 'success',
                icon: <CheckCircle2 size={14} />,
            };
        case 'open':
            return {
                title: 'Schrijf je in',
                badgeLabel: 'Open',
                badgeColor: 'success',
                icon: <Compass size={14} />,
            };
    }
}

export function ReisFormIsland({
    pageState,
    isWaitingForDate,
    nextTrip,
    userSignup,
    registrationStartText,
    participantsCount,
    spotsLeft,
    initialUser,
    termsFileUrl,
    groupsData = null,
    selectedActivities = [],
}: ReisFormIslandProps) {
    const { data: session } = authClient.useSession();
    const router = useRouter();
    const cardRef = useRef<HTMLDivElement | null>(null);
    const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const currentUser: ReisPrefillUser | null = initialUser || session?.user || null;

    const [refreshing, setRefreshing] = useState(false);
    const [isCardVisible, setIsCardVisible] = useState(true);
    const [isFormFocused, setIsFormFocused] = useState(false);

    useEffect(() => {
        return () => {
            if (refreshTimerRef.current) {
                clearTimeout(refreshTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        const node = cardRef.current;
        if (!node || typeof IntersectionObserver === 'undefined') return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.length > 0) {
                    setIsCardVisible(entries[0].isIntersecting);
                }
            },
            { threshold: 0.1 }
        );

        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const handleRefresh = async () => {
        setRefreshing(true);
        try {
            await authClient.getSession();
            router.refresh();
        } catch {
            // Silently recover and reset button state
        } finally {
            refreshTimerRef.current = setTimeout(() => {
                setRefreshing(false);
            }, 600);
        }
    };

    const meta = getStateHeaderMeta(pageState, isWaitingForDate);
    const showMobileActionBar =
        (pageState === 'open' || pageState === 'full_waitlist') &&
        !isCardVisible &&
        !isFormFocused;

    const scrollToActionCard = () => {
        cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    return (
        <>
            <Box
                id="reis-actiekaart"
                ref={cardRef}
                onFocusCapture={() => setIsFormFocused(true)}
                onBlurCapture={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsFormFocused(false);
                    }
                }}
            >
                <Card padding="xl" withBorder shadow="md">
                    <Stack gap="lg">
                        <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
                            <Stack gap={6}>
                                <Box>
                                    <Badge color={meta.badgeColor} variant="light" leftSection={meta.icon}>
                                        {meta.badgeLabel}
                                    </Badge>
                                </Box>
                                <Title order={2} size="h3" c="brand">
                                    {meta.title}
                                </Title>
                            </Stack>

                            {nextTrip && (
                                <ActionIcon
                                    type="button"
                                    variant="subtle"
                                    size="lg"
                                    onClick={() => {
                                        void handleRefresh();
                                    }}
                                    disabled={refreshing}
                                    title="Gegevens vernieuwen"
                                    aria-label="Gegevens vernieuwen"
                                >
                                    <RefreshCcw
                                        size={18}
                                        style={refreshing ? { animation: 'spin 1s linear infinite' } : undefined}
                                    />
                                </ActionIcon>
                            )}
                        </Group>

                        {pageState === 'no_trip' && (
                            <Paper
                                p="xl"
                                withBorder
                                ta="center"
                                style={{
                                    backgroundColor: 'var(--surface-subtle)',
                                    borderColor: 'var(--surface-subtle-border)',
                                }}
                            >
                                <Stack align="center" gap="sm" py="sm">
                                    <ThemeIcon size="xl" variant="light" color="brand">
                                        <Calendar size={26} />
                                    </ThemeIcon>
                                    <Title order={3} size="h4" c="brand">
                                        Nog geen nieuwe reis aangekondigd
                                    </Title>
                                    <Text size="sm" c="dimmed" maw={340}>
                                        Momenteel staat er geen reis open voor inschrijving. Houd deze pagina en onze socials in de gaten voor de volgende bestemming.
                                    </Text>
                                </Stack>
                            </Paper>
                        )}

                        {pageState === 'closed' && (
                            <Paper
                                p="xl"
                                withBorder
                                ta="center"
                                style={{
                                    backgroundColor: 'var(--surface-subtle)',
                                    borderColor: 'var(--surface-subtle-border)',
                                }}
                            >
                                <Stack align="center" gap="sm" py="sm">
                                    <ThemeIcon size="xl" variant="light" color={isWaitingForDate ? 'brand' : 'accent'}>
                                        {isWaitingForDate ? <Clock size={26} /> : <Lock size={26} />}
                                    </ThemeIcon>
                                    <Text size="sm" c="dimmed" maw={340}>
                                        {registrationStartText}
                                    </Text>
                                </Stack>
                            </Paper>
                        )}

                        {pageState === 'signed_up' && userSignup && (
                            <ReisSignupStatus
                                userSignup={userSignup}
                                nextTrip={nextTrip}
                                error={null}
                                groupsData={groupsData}
                                selectedActivities={selectedActivities}
                            />
                        )}

                        {(pageState === 'open' || pageState === 'full_waitlist') && nextTrip && (
                            <ReisRegistrationForm
                                nextTrip={nextTrip}
                                participantsCount={participantsCount}
                                isFull={pageState === 'full_waitlist'}
                                currentUser={currentUser}
                                onRefresh={() => {
                                    void handleRefresh();
                                }}
                                termsFileUrl={termsFileUrl}
                            />
                        )}
                    </Stack>
                </Card>
            </Box>

            {showMobileActionBar && (
                <Box
                    hiddenFrom="lg"
                    pos="fixed"
                    bottom={0}
                    left={0}
                    right={0}
                    bg="var(--mantine-color-body)"
                    px="md"
                    pt="sm"
                    style={{
                        zIndex: 150,
                        borderTop: '1px solid var(--mantine-color-default-border)',
                        paddingBottom: 'calc(var(--mantine-spacing-sm) + env(safe-area-inset-bottom, 0px))',
                    }}
                >
                    <Group justify="space-between" align="center" gap="sm" wrap="nowrap">
                        <Stack gap={0} miw={0}>
                            <Text size="sm" fw={700} truncate>
                                {nextTrip?.name || 'Reis'}
                            </Text>
                            <Text size="xs" c="dimmed" truncate>
                                {pageState === 'full_waitlist'
                                    ? 'Wachtlijst open'
                                    : spotsLeft !== null
                                        ? `${spotsLeft} plekken vrij`
                                        : 'Inschrijving open'}
                            </Text>
                        </Stack>
                        <Button
                            type="button"
                            size="sm"
                            rightSection={<ArrowDown size={16} />}
                            onClick={scrollToActionCard}
                            style={{ flexShrink: 0 }}
                        >
                            {pageState === 'full_waitlist' ? 'Wachtlijst' : 'Inschrijven'}
                        </Button>
                    </Group>
                </Box>
            )}
        </>
    );
}
