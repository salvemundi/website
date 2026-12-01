'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { vacancyAdminSchema, type VacancyAdminForm, type VacancySubmissionDTO } from '@salvemundi/validations';
import {
    withAdminAction,
    withAdminQueryAction,
    type ActionFieldErrors,
} from '@/server/actions/action-wrapper';
import { logFrontendAdminAction } from '@/server/utils/audit-logger';
import type { AdminVacancyDetailDTO, AdminVacancyListItemDTO } from '@/server/dto/vacancy.dto';
import { extractBaseVacancyFormFields, extractVacancyAttachments } from './vacancy-form.utils';
import { createVacancyService } from './vacancy-service.utils';

export type CreateVacancyResult =
    | { success: true; id: number }
    | { success: false; error: string; fieldErrors?: ActionFieldErrors };

export type UpdateVacancyResult =
    | { success: true }
    | { success: false; error: string; fieldErrors?: ActionFieldErrors };

export type DeleteVacancyResult =
    | { success: true }
    | { success: false; error: string };

export type ApproveSubmissionResult =
    | { success: true; vacancyId: number }
    | { success: false; error: string };

export type RejectSubmissionResult =
    | { success: true }
    | { success: false; error: string };

export type DeleteSubmissionResult =
    | { success: true }
    | { success: false; error: string };

function revalidateVacancyPaths(): void {
    revalidatePath('/beheer/bijbanenbank');
    revalidatePath('/bijbanenbank');
}

const positiveIdSchema = z.number().int().positive();

const createVacancyInputSchema = z.object({
    fields: vacancyAdminSchema,
    imageFile: z.custom<File | null>((value) => value === null || value instanceof File),
    documentFile: z.custom<File | null>((value) => value === null || value instanceof File),
});

const updateVacancyInputSchema = z.object({
    id: positiveIdSchema,
    fields: vacancyAdminSchema,
    imageFile: z.custom<File | null>((value) => value === null || value instanceof File),
    documentFile: z.custom<File | null>((value) => value === null || value instanceof File),
    removeImage: z.boolean(),
    removeDocument: z.boolean(),
});

const rejectSubmissionInputSchema = z.object({
    submissionId: positiveIdSchema,
    reason: z.string().trim().min(1, 'Geef een reden op voor afwijzing.').max(1000),
});

function buildAdminFieldsCandidate(formData: FormData) {
    return {
        ...extractBaseVacancyFormFields(formData),
        is_visible: formData.get('is_visible') === 'true',
    };
}

const executeGetAdminVacancies = withAdminQueryAction<void, void, AdminVacancyListItemDTO[]>({
    actionName: 'vacancies-admin.actions.ts][getAdminVacancies',
    feature: 'vacatures',
    fallbackValue: [],
    handler: async () => createVacancyService().getAdminVacancies(),
});

const executeGetAdminVacancyById = withAdminQueryAction<number, number, AdminVacancyDetailDTO | null>({
    actionName: 'vacancies-admin.actions.ts][getAdminVacancyById',
    feature: 'vacatures',
    schema: positiveIdSchema,
    fallbackValue: null,
    handler: async (id) => createVacancyService().getAdminVacancyById(id),
});

const executeGetPendingSubmissions = withAdminQueryAction<void, void, VacancySubmissionDTO[]>({
    actionName: 'vacancies-admin.actions.ts][getPendingSubmissions',
    feature: 'vacatures',
    fallbackValue: [],
    handler: async () => createVacancyService().getPendingSubmissions(),
});

const executeCreateVacancy = withAdminAction<
    FormData,
    { fields: VacancyAdminForm; imageFile: File | null; documentFile: File | null },
    CreateVacancyResult
>({
    actionName: 'vacancies-admin.actions.ts][createVacancyAction',
    feature: 'vacatures',
    schema: createVacancyInputSchema,
    mapInput: (formData) => {
        const attachments = extractVacancyAttachments(formData);
        return {
            fields: buildAdminFieldsCandidate(formData),
            imageFile: attachments.imageFile,
            documentFile: attachments.documentFile,
        };
    },
    validationErrorMessage: 'Ongeldige invoer.',
    fallbackErrorMessage: 'Aanmaken van de vacature is mislukt.',
    handler: async (input, ctx) => {
        const outcome = await createVacancyService().createVacancy({
            data: input.fields,
            imageFile: input.imageFile,
            documentFile: input.documentFile,
            createdBy: ctx.userId,
        });

        if (!outcome.success) {
            return { success: false, error: outcome.error };
        }

        await logFrontendAdminAction({
            action: 'vacatures.vacancy.created',
            resource: {
                type: 'vacancy',
                id: String(outcome.id),
                label: input.fields.title,
            },
            after: {
                title: input.fields.title,
                company: input.fields.company,
                type: input.fields.type,
                location: input.fields.location,
                is_visible: input.fields.is_visible,
                employment_type: input.fields.employment_type,
                working_hours: input.fields.working_hours,
                salary: input.fields.salary,
            },
        });
        revalidateVacancyPaths();
        return { success: true, id: outcome.id };
    },
});

const executeUpdateVacancy = withAdminAction<
    { id: number; formData: FormData },
    {
        id: number;
        fields: VacancyAdminForm;
        imageFile: File | null;
        documentFile: File | null;
        removeImage: boolean;
        removeDocument: boolean;
    },
    UpdateVacancyResult
>({
    actionName: 'vacancies-admin.actions.ts][updateVacancyAction',
    feature: 'vacatures',
    schema: updateVacancyInputSchema,
    mapInput: ({ id, formData }) => {
        const attachments = extractVacancyAttachments(formData);
        return {
            id,
            fields: buildAdminFieldsCandidate(formData),
            imageFile: attachments.imageFile,
            documentFile: attachments.documentFile,
            removeImage: formData.get('removeImage') === 'true',
            removeDocument: formData.get('removeDocument') === 'true',
        };
    },
    validationErrorMessage: 'Ongeldige invoer.',
    fallbackErrorMessage: 'Bijwerken van de vacature is mislukt.',
    handler: async (input) => {
        const service = createVacancyService();
        const existing = await service.getAdminVacancyById(input.id).catch(() => null);
        const outcome = await service.updateVacancy({
            id: input.id,
            data: input.fields,
            imageFile: input.imageFile,
            documentFile: input.documentFile,
            removeImage: input.removeImage,
            removeDocument: input.removeDocument,
        });

        if (!outcome.success) {
            return { success: false, error: outcome.error };
        }

        await logFrontendAdminAction({
            action: 'vacatures.vacancy.updated',
            resource: {
                type: 'vacancy',
                id: String(input.id),
                label: input.fields.title,
            },
            before: existing
                ? {
                    title: existing.title,
                    company: existing.company,
                    type: existing.type,
                    location: existing.location,
                    is_visible: existing.is_visible,
                    employment_type: existing.employment_type,
                    working_hours: existing.working_hours,
                    salary: existing.salary,
                    skills: existing.skills,
                    directions: existing.directions,
                }
                : undefined,
            after: {
                title: input.fields.title,
                company: input.fields.company,
                type: input.fields.type,
                location: input.fields.location,
                is_visible: input.fields.is_visible,
                employment_type: input.fields.employment_type,
                working_hours: input.fields.working_hours,
                salary: input.fields.salary,
                skills: input.fields.skills,
                directions: input.fields.directions,
            },
        });
        revalidateVacancyPaths();
        return { success: true };
    },
});

const executeDeleteVacancy = withAdminAction<number, number, DeleteVacancyResult>({
    actionName: 'vacancies-admin.actions.ts][deleteVacancyAction',
    feature: 'vacatures',
    schema: positiveIdSchema,
    validationErrorMessage: 'Ongeldig vacature-ID.',
    fallbackErrorMessage: 'Verwijderen van de vacature is mislukt.',
    handler: async (id) => {
        const service = createVacancyService();
        const existing = await service.getAdminVacancyById(id).catch(() => null);
        const outcome = await service.deleteVacancy(id);
        if (!outcome.success) {
            return { success: false, error: outcome.error };
        }

        await logFrontendAdminAction({
            action: 'vacatures.vacancy.deleted',
            resource: {
                type: 'vacancy',
                id: String(id),
                label: existing?.title ?? `Vacature #${id}`,
            },
            before: existing
                ? {
                    title: existing.title,
                    company: existing.company,
                    type: existing.type,
                    location: existing.location,
                    is_visible: existing.is_visible,
                }
                : undefined,
        });
        revalidateVacancyPaths();
        return { success: true };
    },
});

const executeApproveSubmission = withAdminAction<number, number, ApproveSubmissionResult>({
    actionName: 'vacancies-admin.actions.ts][approveSubmissionAction',
    feature: 'vacatures',
    schema: positiveIdSchema,
    validationErrorMessage: 'Ongeldig aanmeldings-ID.',
    fallbackErrorMessage: 'Goedkeuren van de aanmelding is mislukt.',
    handler: async (submissionId, ctx) => {
        const outcome = await createVacancyService().approveSubmission(submissionId, ctx.userId);
        if (!outcome.success) {
            return { success: false, error: outcome.error };
        }

        await logFrontendAdminAction({
            action: 'vacatures.submission.approved',
            resource: {
                type: 'vacancy_submission',
                id: String(submissionId),
                label: outcome.title,
            },
            before: { status: 'pending_review' },
            after: { status: 'approved', vacancy_id: outcome.vacancyId },
            metadata: { vacancy_id: outcome.vacancyId },
        });
        revalidateVacancyPaths();
        return { success: true, vacancyId: outcome.vacancyId };
    },
});

const executeRejectSubmission = withAdminAction<
    { submissionId: number; reason: string },
    { submissionId: number; reason: string },
    RejectSubmissionResult
>({
    actionName: 'vacancies-admin.actions.ts][rejectSubmissionAction',
    feature: 'vacatures',
    schema: rejectSubmissionInputSchema,
    validationErrorMessage: 'Geef een reden op voor afwijzing.',
    fallbackErrorMessage: 'Afwijzen van de aanmelding is mislukt.',
    handler: async (input, ctx) => {
        const outcome = await createVacancyService().rejectSubmission(
            input.submissionId,
            input.reason,
            ctx.userId
        );
        if (!outcome.success) {
            return { success: false, error: outcome.error };
        }

        await logFrontendAdminAction({
            action: 'vacatures.submission.rejected',
            resource: {
                type: 'vacancy_submission',
                id: String(input.submissionId),
                label: outcome.title,
            },
            before: { status: 'pending_review' },
            after: { status: 'rejected', reason: input.reason },
            metadata: { reason: input.reason },
        });
        revalidateVacancyPaths();
        return { success: true };
    },
});

const executeDeleteSubmission = withAdminAction<number, number, DeleteSubmissionResult>({
    actionName: 'vacancies-admin.actions.ts][deleteSubmissionAction',
    feature: 'vacatures',
    schema: positiveIdSchema,
    validationErrorMessage: 'Ongeldig aanmeldings-ID.',
    fallbackErrorMessage: 'Verwijderen van de aanmelding is mislukt.',
    handler: async (submissionId) => {
        const outcome = await createVacancyService().deleteSubmission(submissionId);
        if (!outcome.success) {
            return { success: false, error: outcome.error };
        }

        await logFrontendAdminAction({
            action: 'vacatures.submission.deleted',
            resource: {
                type: 'vacancy_submission',
                id: String(submissionId),
                label: outcome.title,
            },
            before: { title: outcome.title },
        });
        revalidateVacancyPaths();
        return { success: true };
    },
});

export async function getAdminVacancies(): Promise<AdminVacancyListItemDTO[]> {
    return executeGetAdminVacancies(undefined);
}

export async function getAdminVacancyById(id: number): Promise<AdminVacancyDetailDTO | null> {
    return executeGetAdminVacancyById(id);
}

export async function getPendingSubmissions(): Promise<VacancySubmissionDTO[]> {
    return executeGetPendingSubmissions(undefined);
}

export async function createVacancyAction(formData: FormData): Promise<CreateVacancyResult> {
    return executeCreateVacancy(formData);
}

export async function updateVacancyAction(id: number, formData: FormData): Promise<UpdateVacancyResult> {
    return executeUpdateVacancy({ id, formData });
}

export async function deleteVacancyAction(id: number): Promise<DeleteVacancyResult> {
    return executeDeleteVacancy(id);
}

export async function approveSubmissionAction(submissionId: number): Promise<ApproveSubmissionResult> {
    return executeApproveSubmission(submissionId);
}

export async function rejectSubmissionAction(
    submissionId: number,
    reason: string
): Promise<RejectSubmissionResult> {
    return executeRejectSubmission({ submissionId, reason });
}

export async function deleteSubmissionAction(submissionId: number): Promise<DeleteSubmissionResult> {
    return executeDeleteSubmission(submissionId);
}
