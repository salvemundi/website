import { notFound } from 'next/navigation';
import VacancyBeheerFormIsland from '@/components/islands/beheer/vacancies/VacancyBeheerFormIsland';
import { getBeheerVacancyById } from '@/server/actions/vacancies/vacancies-beheer.actions';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

interface EditVacancyPageProps {
    params: Promise<{ id: string }>;
}

export default async function EditVacancyPage({ params }: EditVacancyPageProps) {
    await guardBeheerPage('vacatures');
    const { id } = await params;
    const vacancyId = Number(id);
    if (!Number.isInteger(vacancyId)) notFound();

    const vacancy = await getBeheerVacancyById(vacancyId);
    if (!vacancy) notFound();

    return <VacancyBeheerFormIsland vacancyId={vacancyId} initialData={vacancy} />;
}
