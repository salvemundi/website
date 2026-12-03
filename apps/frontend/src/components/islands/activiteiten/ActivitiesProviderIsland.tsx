'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, LayoutGrid, List, Calendar as CalendarIcon, Search } from 'lucide-react';
import { Box, Button, CloseButton, Group, Paper, Stack, TextInput } from '@mantine/core';
import CalendarView from './CalendarView';
import DayDetails from './DayDetails';
import ActiviteitList from './ActiviteitList';
import CalendarExportButton from './CalendarExportButton';
import type { Activiteit } from '@salvemundi/validations/schema/activity.zod';
import { getPublicActivitiesWithPast } from '@/server/actions/events/activiteiten/activiteiten-public.actions';
import { slugify } from '@/shared/lib/utils/slug';
import { getActivityUrl } from '@/shared/lib/utils/activity';
import { getActivityStartTimestamp, isActivityPast } from '@/shared/lib/utils/date';

interface ActivitiesProviderIslandProps {
    events?: (Activiteit & { is_signed_up?: boolean })[];
    serverTime?: string;
    initialViewMode?: 'list' | 'grid' | 'calendar';
    initialShowPast?: boolean;
    isLoggedIn?: boolean;
    calendarToken?: string | null;
}

export default function ActivitiesProviderIsland({
    events = [],
    serverTime,
    initialViewMode = 'list',
    initialShowPast = false,
    isLoggedIn = false,
    calendarToken = null
}: ActivitiesProviderIslandProps) {
    const router = useRouter();
    const searchParams = useSearchParams();

    const [viewMode, setViewModeState] = useState<'list' | 'grid' | 'calendar'>(initialViewMode);

    const setViewMode = useCallback((mode: 'list' | 'grid' | 'calendar') => {
        setViewModeState(mode);
        document.cookie = `activities_view_mode=${mode}; path=/; max-age=31536000; SameSite=Lax`;
    }, []);

    const [allEvents, setAllEvents] = useState<(Activiteit & { is_signed_up?: boolean })[]>(events);
    const [hasLoadedPast, setHasLoadedPast] = useState<boolean>(initialShowPast);
    const [isLoadingPast, setIsLoadingPast] = useState<boolean>(false);
    const [showPastActivities, setShowPastActivitiesState] = useState<boolean>(initialShowPast);
    const [searchQuery, setSearchQuery] = useState<string>('');

    const toggleShowPastActivities = useCallback(() => {
        const next = !showPastActivities;
        setShowPastActivitiesState(next);
        document.cookie = `activities_show_past=${next}; path=/; max-age=31536000; SameSite=Lax`;

        if (next && !hasLoadedPast && !isLoadingPast) {
            setIsLoadingPast(true);
            void getPublicActivitiesWithPast()
                .then((fetched) => {
                    setAllEvents(fetched);
                    setHasLoadedPast(true);
                })
                .catch(() => {
                    setShowPastActivitiesState(false);
                })
                .finally(() => {
                    setIsLoadingPast(false);
                });
        }
    }, [showPastActivities, hasLoadedPast, isLoadingPast]);

    const [selectedDay, setSelectedDay] = useState<Date | null>(null);
    const [currentDate, setCurrentDate] = useState(serverTime ? new Date(serverTime) : new Date());

    const filteredEvents = useMemo(() => {
        const now = serverTime ? new Date(serverTime) : new Date();
        let filtered = allEvents;

        if (!showPastActivities) {
            filtered = filtered.filter(event => !isActivityPast(event, now));
        }

        const normalizedQuery = searchQuery.trim().toLowerCase();
        if (normalizedQuery) {
            filtered = filtered.filter((event) => {
                const nameMatch = event.name.toLowerCase().includes(normalizedQuery);
                const locationMatch = (event.location ?? '').toLowerCase().includes(normalizedQuery);
                const committeeMatch = (event.committee_name ?? '').toLowerCase().includes(normalizedQuery);
                return nameMatch || locationMatch || committeeMatch;
            });
        }

        return [...filtered].sort((a, b) => {
            const isAPast = isActivityPast(a, now);
            const isBPast = isActivityPast(b, now);

            if (isAPast !== isBPast) return isAPast ? 1 : -1;

            const aTime = getActivityStartTimestamp(a);
            const bTime = getActivityStartTimestamp(b);

            if (!isAPast) {
                return aTime - bTime;
            } else {
                return bTime - aTime;
            }
        });
    }, [allEvents, showPastActivities, searchQuery, serverTime]);

    const handleShowDetails = useCallback((activity: Activiteit) => {
        router.push(getActivityUrl({ name: activity.name || '', custom_url: activity.custom_url }));
    }, [router]);

    useEffect(() => {
        const status = searchParams.get('payment_status');
        const eventId = searchParams.get('event_id');

        if (status === 'success' && eventId) {
            const event = allEvents.find(e => e.id.toString() === eventId.toString());
            const slug = event ? slugify(event.name || '') : eventId;
            router.replace(`/activiteiten/${slug}`);
        }
    }, [searchParams, router, allEvents]);

    return (
        <Stack gap="lg" w="100%">
            <Group justify="space-between" align="center" wrap="wrap" gap="md">
                <Paper p={4} withBorder w={{ base: '100%', sm: 'auto' }}>
                    <Group gap={4} role="tablist" aria-label="Weergavemodus" grow>
                        <Button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'list'}
                            size="xs"
                            variant={viewMode === 'list' ? 'filled' : 'subtle'}
                            onClick={() => setViewMode('list')}
                            leftSection={<List size={16} />}
                        >
                            Lijst
                        </Button>
                        <Button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'grid'}
                            size="xs"
                            variant={viewMode === 'grid' ? 'filled' : 'subtle'}
                            onClick={() => setViewMode('grid')}
                            leftSection={<LayoutGrid size={16} />}
                        >
                            Kaarten
                        </Button>
                        <Button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'calendar'}
                            size="xs"
                            visibleFrom="lg"
                            variant={viewMode === 'calendar' ? 'filled' : 'subtle'}
                            onClick={() => setViewMode('calendar')}
                            leftSection={<CalendarIcon size={16} />}
                        >
                            Kalender
                        </Button>
                    </Group>
                </Paper>

                <Group gap="sm" wrap="wrap" w={{ base: '100%', sm: 'auto' }}>
                    <TextInput
                        size="sm"
                        placeholder="Zoek activiteit..."
                        aria-label="Zoek activiteit"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.currentTarget.value)}
                        leftSection={<Search size={16} />}
                        rightSection={
                            searchQuery ? (
                                <CloseButton
                                    size="sm"
                                    aria-label="Zoekopdracht wissen"
                                    onClick={() => setSearchQuery('')}
                                />
                            ) : null
                        }
                        w={{ base: '100%', sm: 220 }}
                    />

                    <CalendarExportButton
                        calendarToken={calendarToken}
                        isLoggedIn={isLoggedIn}
                    />

                    <Button
                        type="button"
                        size="sm"
                        variant={showPastActivities ? 'filled' : 'default'}
                        loading={isLoadingPast}
                        onClick={toggleShowPastActivities}
                        rightSection={showPastActivities ? <EyeOff size={14} /> : <Eye size={14} />}
                    >
                        {showPastActivities ? 'Verberg afgelopen' : 'Toon afgelopen'}
                    </Button>
                </Group>
            </Group>

            <Box w="100%">
                {viewMode === 'calendar' && (
                    <>
                        <Box visibleFrom="lg">
                            <CalendarView
                                currentDate={currentDate}
                                events={filteredEvents}
                                selectedDay={selectedDay}
                                onSelectDay={setSelectedDay}
                                onEventClick={handleShowDetails}
                                onPrevMonth={() => {
                                    const d = new Date(currentDate);
                                    d.setMonth(d.getMonth() - 1);
                                    setCurrentDate(d);
                                }}
                                onNextMonth={() => {
                                    const d = new Date(currentDate);
                                    d.setMonth(d.getMonth() + 1);
                                    setCurrentDate(d);
                                }}
                                onGoToDate={(d: Date) => setCurrentDate(d)}
                            />
                        </Box>
                        <Box hiddenFrom="lg">
                            <ActiviteitList
                                events={filteredEvents}
                                onEventClick={handleShowDetails}
                            />
                        </Box>
                    </>
                )}

                {viewMode === 'list' && (
                    <ActiviteitList
                        events={filteredEvents}
                        onEventClick={handleShowDetails}
                        serverTime={serverTime}
                    />
                )}

                {viewMode === 'grid' && (
                    <ActiviteitList
                        events={filteredEvents}
                        onEventClick={handleShowDetails}
                        variant="grid"
                        serverTime={serverTime}
                    />
                )}
            </Box>

            {selectedDay && (
                <DayDetails
                    selectedDay={selectedDay}
                    activities={filteredEvents}
                    onClose={() => setSelectedDay(null)}
                    onEventClick={handleShowDetails}
                />
            )}
        </Stack>
    );
}
