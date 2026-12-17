import 'server-only';

import { after } from 'next/server';
import { z } from 'zod';
import type { VacancyDTO } from '@salvemundi/validations';
import { isActionFailure, withAction } from '@/server/actions/action-wrapper';
import { createVacancyService } from '@/server/actions/vacancies/vacancy-service.utils';

export type VerifySubmissionResult =
    | { success: true; alreadyVerified?: boolean }
    | { success: false; error: string };

const vacancyIdSchema = z.number().int().positive();
const verifyTokenSchema = z.string().trim().min(1, 'Ongeldige verificatielink.');

const executeGetVacancies = withAction<void, void, VacancyDTO[]>({
    actionName: 'public-vacancies.queries.ts][getVacancies',
    handler: async () => createVacancyService().getPublicVacancies(),
});

const executeGetVacancyById = withAction<number, number, VacancyDTO | null>({
    actionName: 'public-vacancies.queries.ts][getVacancyById',
    schema: vacancyIdSchema,
    handler: async (id) => createVacancyService().getPublicVacancyById(id),
});

const executeVerifySubmission = withAction<string, string, VerifySubmissionResult>({
    actionName: 'public-vacancies.queries.ts][verifySubmission',
    rateLimit: {
        key: 'vacancy-verify',
        limit: 20,
        windowSeconds: 300,
        errorMessage: 'Te veel verificatiepogingen. Probeer het later opnieuw.',
    },
    schema: verifyTokenSchema,
    validationErrorMessage: 'Ongeldige verificatielink.',
    fallbackErrorMessage: 'Er ging iets mis bij het verifiëren van je e-mailadres.',
    handler: async (token, ctx) => {
        const baseUrl = await ctx.getBaseUrl();
        return createVacancyService().verifySubmission(token, {
            baseUrl,
            scheduleBackground: (task) => after(task),
        });
    },
});

export async function getVacancies(): Promise<VacancyDTO[]> {
    const result = await executeGetVacancies(undefined);
    return isActionFailure(result) ? [] : result;
}

export async function getVacancyById(id: number): Promise<VacancyDTO | null> {
    const result = await executeGetVacancyById(id);
    return isActionFailure(result) ? null : result;
}

export async function verifySubmission(token: string): Promise<VerifySubmissionResult> {
    return executeVerifySubmission(token);
}
