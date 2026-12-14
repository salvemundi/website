import type { Metadata } from 'next';
import { Container, Group, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getCoboBeheerSettings } from '@/server/actions/beheer/cobo/beheer-cobo.actions';
import {
    getCoboEventsDb,
    getLatestActiveCoboDb,
    getActiveBoardMembersDb,
    getCoboGuestBoardsDb
} from '@/server/queries/cobo/beheer-cobo.queries';
import CoboManagementIsland from '@/components/islands/beheer/cobo/CoboManagementIsland';
import CoboEventSwitcher from '@/components/islands/beheer/cobo/CoboEventSwitcher';
import CoboVisibilityToggle from '@/components/islands/beheer/cobo/CoboVisibilityToggle';
import { connection } from 'next/server';
import { cookies } from 'next/headers';
import type { CoboEvent } from '@salvemundi/validations';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export async function generateMetadata(): Promise<Metadata> {
    const latestEvent = await getLatestActiveCoboDb();
    const title = latestEvent?.title ? `${latestEvent.title} - Beheer | Salve Mundi` : 'CoBo Beheer | Salve Mundi';
    return { title, description: 'Beheer de Constitutieborrel (CoBo) instellingen, voorkeuren en gasten.' };
}

export default async function BeheerCoboPage() {
    await connection();
    await guardBeheerPage('cobo');

    const [events, settings, cookieStore] = await Promise.all([
        getCoboEventsDb(),
        getCoboBeheerSettings().catch(() => ({
            show: true,
            disabled_message: null,
            canToggleVisibility: true
        })),
        cookies()
    ]);

    const cookieSelectedId = cookieStore.get('cobo_beheer_selected_id')?.value;
    const selectedId = cookieSelectedId ? Number(cookieSelectedId) : undefined;
    const activeEvent = (selectedId ? events.find(e => e.id === selectedId) : events[0]) as CoboEvent | undefined;

    const cookieTab = cookieStore.get('cobo_beheer_tab')?.value;
    const initialTab = cookieTab === 'preferences' ? 'preferences' : 'queue';

    const cookieQueueSubtab = cookieStore.get('cobo_beheer_queue_subtab')?.value;
    const initialQueueSubtab = (cookieQueueSubtab === 'completed' || cookieQueueSubtab === 'late') ? cookieQueueSubtab : 'queue';

    const boardPreferences = activeEvent ? await getActiveBoardMembersDb(activeEvent.id) : [];
    const guestBoards = activeEvent ? await getCoboGuestBoardsDb(activeEvent.id) : [];
    const pageTitle = activeEvent?.title ? `CoBo Beheer: ${activeEvent.title}` : 'CoBo Beheer';

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={pageTitle}
                    backHref="/beheer"
                    actions={
                        <Group gap="xs" wrap="wrap">
                            <CoboEventSwitcher
                                events={events}
                                activeEvent={activeEvent ?? null}
                            />
                            <CoboVisibilityToggle
                                initialVisible={settings.show}
                                canToggle={settings.canToggleVisibility}
                            />
                        </Group>
                    }
                />

                <CoboManagementIsland
                    events={events}
                    activeEvent={activeEvent ?? null}
                    initialPreferences={boardPreferences}
                    initialGuestBoards={guestBoards}
                    initialTab={initialTab}
                    initialQueueSubtab={initialQueueSubtab}
                />
            </Stack>
        </Container>
    );
}
