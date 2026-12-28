import VacancyBeheerFormIsland from '@/components/islands/beheer/vacancies/VacancyBeheerFormIsland';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export default async function NewVacancyPage() {
    await guardBeheerPage('vacatures');
    return <VacancyBeheerFormIsland />;
}
