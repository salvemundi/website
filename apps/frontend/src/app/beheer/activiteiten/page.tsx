import type { Metadata } from 'next';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import BeheerActivitiesIsland from '@/components/islands/beheer/activities/BeheerActivitiesIsland';
import { getBeheerActivities } from '@/server/actions/events/activiteiten/activiteiten-read.actions';
import { getCommittees } from '@/server/queries/commissies/public-committees.queries';
import { fetchUserCommitteesDb } from '@/server/internal/leden/leden-db.utils';
import { hasActivityCommitteeAccess } from '@/server/internal/activiteiten/activity-bola.utils';
import { getPermissions } from '@/shared/lib/permissions';
import { safeConsoleError } from '@/shared/lib/logger';
import { type BeheerActivity } from '@salvemundi/validations';
import { type Committee } from '@salvemundi/validations/schema/committees.zod';

export const metadata: Metadata = {
    title: 'Beheer Activiteiten | SV Salve Mundi'
};

export default async function BeheerActiviteitenPage() {
    await guardBeheerPage('activiteiten');
    const session = await getEnrichedSession();
    const user = session?.user;

    let userCommittees: Awaited<ReturnType<typeof fetchUserCommitteesDb>> = [];
    try {
        userCommittees = await fetchUserCommitteesDb(user?.id || '');
    } catch (error) {
        safeConsoleError('[page.tsx][BeheerActiviteitenPage] ', error);
    }

    const permissions = getPermissions(userCommittees);

    const [initialEvents, committees] = await Promise.all([
        getBeheerActivities(undefined, 'all'),
        getCommittees()
    ]);

    const events = initialEvents as unknown as BeheerActivity[];
    const manageableEventIds = events
        .filter((event) => hasActivityCommitteeAccess(userCommittees, event.committee_id))
        .map((event) => event.id);
    const editableEventIds = events
        .filter((event) => hasActivityCommitteeAccess(userCommittees, event.committee_id, { requireLeader: true }))
        .map((event) => event.id);

    return (
        <BeheerActivitiesIsland
            initialEvents={events}
            committees={committees as unknown as Committee[]}
            userId={session?.user.id}
            userCommittees={userCommittees as unknown as Committee[]}
            permissions={permissions}
            manageableEventIds={manageableEventIds}
            editableEventIds={editableEventIds}
        />
    );
}
