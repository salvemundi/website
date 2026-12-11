import { Container, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import type { VacancyDTO } from '@salvemundi/validations';
import { getVacancies } from '@/server/actions/vacancies/vacancies-public.actions';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import BijbanenbankIsland from '@/components/islands/vacancies/BijbanenbankIsland';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Bijbanenbank | SV Salve Mundi',
    description: 'Bekijk stages en bijbanen die door bedrijven zijn aangeboden aan leden van Salve Mundi.'
};

// Anonymous visitors only get the title/image/type — everything else requires a login.
function redactForAnonymous(vacancies: VacancyDTO[]): VacancyDTO[] {
    return vacancies.map((vacancy) => ({
        ...vacancy,
        company: '',
        description: '',
        contact_email: '',
        contact_phone: null,
        contact_website: null,
        location: '',
        salary: null,
        employment_type: null,
        working_hours: null,
        directions: [],
        skills: [],
        document: null
    }));
}

export default async function BijbanenbankPage() {
    const [vacancies, session] = await Promise.all([
        getVacancies(),
        getEnrichedSession()
    ]);
    const isLoggedIn = !!session?.user;
    const visibleVacancies = isLoggedIn ? vacancies : redactForAnonymous(vacancies);

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Bijbanenbank"
                    subtitle="Stages en bijbanen aangeboden door bedrijven aan leden van Salve Mundi."
                    backHref={isLoggedIn ? '/profiel' : '/'}
                />

                <BijbanenbankIsland vacancies={visibleVacancies} isLoggedIn={isLoggedIn} />
            </Stack>
        </Container>
    );
}
