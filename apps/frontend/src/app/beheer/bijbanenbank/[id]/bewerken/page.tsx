import { notFound } from 'next/navigation';
import VacancyBeheerFormIsland from '@/components/islands/beheer/vacancies/VacancyBeheerFormIsland';
import { getBeheerVacancyById } from '@/server/actions/vacancies/vacancies-beheer.actions';

interface EditVacancyPageProps {
    params: Promise<{ id: string }>;
}

export default async function EditVacancyPage({ params }: EditVacancyPageProps) {
    const { id } = await params;
    const vacancyId = Number(id);
    if (!Number.isInteger(vacancyId)) notFound();

    const vacancy = await getBeheerVacancyById(vacancyId);
    if (!vacancy) notFound();

    return <VacancyBeheerFormIsland vacancyId={vacancyId} initialData={vacancy} />;
}
