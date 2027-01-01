import type { Metadata } from 'next';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { notFound } from 'next/navigation';
import { getActivityById } from '@/server/queries/activiteiten/public-activiteiten.queries';
import { verifyActivityBOLA } from '@/server/actions/events/activiteiten/activiteiten-write.actions';
import { getActivitySignups } from '@/server/actions/beheer/activiteiten/beheer-activiteiten-core.actions';
import AttendanceIsland from '@/components/islands/activiteiten/AttendanceIsland';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import { getPermissions } from '@/shared/lib/permissions';

export const metadata: Metadata = {
    title: 'Aanwezigheidsbeheer | SV Salve Mundi'
};

interface PageProps {
    params: Promise<{ id: string }>;
}

export default async function AttendancePage({ params }: PageProps) {
    const { id } = await params;
    const { isAuthorized, user } = await checkBeheerAccess();

    if (!isAuthorized || !user) return notFound();

    const permissions = getPermissions(user.committees);
    if (!permissions.includes('activiteiten')) {
        return <BeheerUnauthorized title="Aanwezigheidsbeheer" backHref="/beheer/activiteiten" />;
    }

    try {
        await verifyActivityBOLA(Number(id));
    } catch {
        return (
            <BeheerUnauthorized
                title="Aanwezigheidsbeheer"
                description="Je mag alleen de aanwezigheid van activiteiten van je eigen commissie beheren."
                backHref="/beheer/activiteiten"
            />
        );
    }

    const [activity, signups] = await Promise.all([
        getActivityById(id),
        getActivitySignups(id)
    ]);

    if (!activity) return notFound();

    const mappedSignups = signups.map(s => ({
        id: s.id || 0,
        participant_name: s.participant_name || 'Onbekend',
        participant_email: s.participant_email || 'Geen email',
        checked_in: !!s.checked_in,
        qr_token: s.qr_token || undefined,
        checked_in_at: s.checked_in_at || null
    }));

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Aanwezigheid"
                    subtitle={`Beheer de aanwezigheid voor "${activity.name}".`}
                    backHref={`/beheer/activiteiten/${id}/aanmeldingen`}
                />

                <AttendanceIsland
                    eventId={String(activity.id)}
                    eventName={activity.name}
                    initialSignups={mappedSignups}
                />
            </Stack>
        </Container>
    );
}


