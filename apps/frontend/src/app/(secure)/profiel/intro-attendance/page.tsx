import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { getIntroAttendanceAccess, getAttendanceGroupsForUser } from '@/server/actions/public/intro-attendance.actions';
import IntroAttendanceIsland from '@/components/islands/account/intro/IntroAttendanceIsland';

export const metadata: Metadata = {
    title: 'Groepje Aanwezigheid | SV Salve Mundi'
};

interface Props {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function IntroAttendancePage({ searchParams }: Props) {
    const { isCrew, ledGroupIds } = await getIntroAttendanceAccess();

    if (!isCrew && ledGroupIds.length === 0) {
        redirect('/profiel');
    }

    const resolvedSearchParams = await searchParams;
    const groupParam = typeof resolvedSearchParams.group === 'string' ? Number(resolvedSearchParams.group) : undefined;
    const initialGroupId = groupParam !== undefined && !Number.isNaN(groupParam) ? groupParam : null;

    const groups = await getAttendanceGroupsForUser();

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Groepje Aanwezigheid"
                    subtitle="Houd per dag bij wie er aanwezig is en wie er 's avonds al naar huis is."
                    backHref="/profiel"
                />

                <IntroAttendanceIsland groups={groups} isCrew={isCrew} initialGroupId={initialGroupId} />
            </Stack>
        </Container>
    );
}
