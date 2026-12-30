import type { Metadata } from 'next';
import { Button, Container, Divider, Group, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import { notFound } from 'next/navigation';
import Link from '@/components/ui/Link';
import ActiviteitAanmeldingenIsland from '@/components/islands/beheer/activities/ActiviteitAanmeldingenIsland';
import { type Signup, type BeheerEvent } from '@/lib/activities/activity-signup.types';
import {
    getActivityByIdInternal,
    getActivitySignupsInternal
} from '@/server/queries/activiteiten/beheer-activiteiten.queries';
import { hasActivityCommitteeAccess } from '@/server/internal/activiteiten/activity-bola.utils';
import { canExportFeature } from '@/shared/lib/permissions';

export const metadata: Metadata = {
    title: 'Activiteit Aanmeldingen | SV Salve Mundi'
};

export default async function AanmeldingenPage({ params }: { params: Promise<{ id: string }> }) {
    const resolvedParams = await params;
    const id = resolvedParams.id;

    const { user } = await guardBeheerPage('activiteiten');

    const eventData = await getActivityByIdInternal(id);
    if (!eventData) return notFound();

    const userCommittees = user.committees;
    if (!hasActivityCommitteeAccess(userCommittees, eventData.committee_id)) {
        return (
            <BeheerUnauthorized
                title="Aanmeldingen"
                description="Je mag alleen de aanmeldingen van activiteiten van je eigen commissie bekijken."
                backHref="/beheer/activiteiten"
            />
        );
    }

    const event: BeheerEvent = {
        id: eventData.id,
        name: eventData.name,
        price_members: Number(eventData.price_members),
        max_sign_ups: eventData.max_sign_ups
    };

    const dbSignups = await getActivitySignupsInternal(id);

    const signups: Signup[] = dbSignups.map(s => ({
        id: s.id,
        participant_name: s.participant_name || 'Onbekend',
        participant_email: s.participant_email || '-',
        participant_phone: s.participant_phone,
        payment_status: s.payment_status || 'open',
        amount_paid: s.amount_paid,
        created_at: s.created_at || new Date().toISOString(),
        checked_in: !!s.checked_in,
        checked_in_at: s.checked_in_at || null,
        is_member: !!s.is_member,
        directus_relations: s.directus_relations as unknown as Signup['directus_relations']
    }));

    const canCheckIn = hasActivityCommitteeAccess(userCommittees, eventData.committee_id);
    const canAccessEdit = hasActivityCommitteeAccess(userCommittees, eventData.committee_id, { requireLeader: true });
    const canExport = canExportFeature(userCommittees, 'activiteiten', {
        resourceCommitteeId: eventData.committee_id,
    });

    const totalSignups = signups.length;
    const checkedInCount = signups.filter(s => s.checked_in).length;
    const spotsLeft = event.max_sign_ups ? event.max_sign_ups - totalSignups : null;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Aanmeldingen"
                    subtitle={`Lijst van deelnemers voor "${event.name}"`}
                    backHref="/beheer/activiteiten"
                    actions={
                        <Group gap="md" wrap="wrap">
                            <Button
                                component={Link}
                                href={`/beheer/activiteiten/${id}/scanner`}
                                size="sm"
                                visibleFrom="md"
                            >
                                Scanner
                            </Button>
                            <Paper withBorder px="md" py="xs" visibleFrom="md">
                                <Group gap="md" wrap="nowrap">
                                    <Stack gap={2} align="center" px={4}>
                                        <Text size="xs" c="dimmed" fw={600} lh={1}>Totaal</Text>
                                        <Text size="sm" fw={700} lh={1}>{totalSignups}</Text>
                                    </Stack>
                                    <Divider orientation="vertical" />
                                    <Stack gap={2} align="center" px={4}>
                                        <Text size="xs" c="dimmed" fw={600} lh={1}>Ingecheckt</Text>
                                        <Text size="sm" fw={700} lh={1} c="success">{checkedInCount}</Text>
                                    </Stack>
                                    {spotsLeft !== null && (
                                        <>
                                            <Divider orientation="vertical" />
                                            <Stack gap={2} align="center" px={4}>
                                                <Text size="xs" c="dimmed" fw={600} lh={1}>Plekken over</Text>
                                                <Text size="sm" fw={700} lh={1}>{spotsLeft}</Text>
                                            </Stack>
                                        </>
                                    )}
                                </Group>
                            </Paper>
                        </Group>
                    }
                />

                <ActiviteitAanmeldingenIsland
                    event={event}
                    initialSignups={signups}
                    canAccessEdit={canAccessEdit}
                    canCheckIn={canCheckIn}
                    canExport={canExport}
                />
            </Stack>
        </Container>
    );
}