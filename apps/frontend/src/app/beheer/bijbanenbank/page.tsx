import { Box } from '@mantine/core';
import BeheerVacanciesIsland from '@/components/islands/beheer/vacancies/BeheerVacanciesIsland';
import { getBeheerVacancies, getPendingSubmissions } from '@/server/actions/vacancies/vacancies-beheer.actions';

export const dynamic = 'force-dynamic';

export default async function BijbanenbankBeheerPage() {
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
