import type { Metadata } from 'next';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';
import { verifyActivityBOLA } from '@/server/actions/events/activiteiten/activiteiten-write.actions';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import { notFound } from 'next/navigation';
import {
    getActivityByIdInternal,
    getActivitySignupsInternal
} from '@/server/queries/activiteiten/beheer-activiteiten.queries';
import AttendanceIsland from '@/components/islands/activiteiten/AttendanceIsland';
import { safeConsoleError } from '@/server/utils/logger';

export const metadata: Metadata = {
    title: 'Scanner | SV Salve Mundi'
};

interface ScannerSignup {
    id: number;
    participant_name: string;
    participant_email: string;
    checked_in: boolean;
    qr_token?: string;
    checked_in_at: string | null;
}

export default async function ScannerPage({ params }: { params: Promise<{ id: string }> }) {
    await guardBeheerPage('activiteiten');
    const resolvedParams = await params;
    const id = resolvedParams.id;

    try {
        await verifyActivityBOLA(Number(id));
    } catch {
        return (
            <BeheerUnauthorized
                title="Activiteit Scanner"
                description="Je mag alleen de scanner van activiteiten van je eigen commissie gebruiken."
            />
        );
    }

    let eventData: Awaited<ReturnType<typeof getActivityByIdInternal>> | null = null;
    let initialSignups: ScannerSignup[] = [];

    try {
        eventData = await getActivityByIdInternal(id);

        if (eventData) {
            const dbSignups = await getActivitySignupsInternal(id) as unknown as Array<{
                id?: number | null;
                participant_name?: string | null;
                participant_email?: string | null;
                checked_in?: boolean | null;
                qr_token?: string | null;
                checked_in_at?: string | null;
            }>;

            initialSignups = dbSignups.map(s => ({
                id: s.id || 0,
                participant_name: s.participant_name || 'Onbekend',
                participant_email: s.participant_email || '-',
                checked_in: !!s.checked_in,
                qr_token: s.qr_token || undefined,
                checked_in_at: s.checked_in_at || null
            }));
        }
    } catch (error) {
        safeConsoleError('[page.tsx][ScannerPage] ', error);
        return notFound();
    }

    if (!eventData) return notFound();

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Scanner"
                    subtitle={`Scanner voor: "${eventData.name}"`}
                    backHref={`/beheer/activiteiten/${id}/aanmeldingen`}
                />

                <AttendanceIsland eventId={String(eventData.id)} eventName={eventData.name} initialSignups={initialSignups} />
            </Stack>
        </Container>
    );
}