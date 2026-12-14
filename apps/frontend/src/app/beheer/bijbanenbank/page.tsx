import { Box } from '@mantine/core';
import BeheerVacanciesIsland from '@/components/islands/beheer/vacancies/BeheerVacanciesIsland';
import { getBeheerVacancies, getPendingSubmissions } from '@/server/actions/vacancies/vacancies-beheer.actions';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const dynamic = 'force-dynamic';

export default async function BijbanenbankBeheerPage() {
    await guardBeheerPage('vacatures');
    const [vacancies, submissions] = await Promise.all([
        getBeheerVacancies(),
        getPendingSubmissions()
    ]);

    const vacancyRows = vacancies.map((v) => ({
        id: v.id,
        title: v.title ?? '',
        company: v.company ?? '',
        type: v.type ?? '',
        is_visible: v.is_visible ?? false,
        published_at: v.published_at ?? ''
    }));

    return (
        <Box pb="xl">
            <BeheerVacanciesIsland vacancies={vacancyRows} submissions={submissions} />
        </Box>
    );
}
