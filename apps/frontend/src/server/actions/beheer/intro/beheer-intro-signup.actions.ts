'use server';

import 'server-only';
import { revalidatePath } from 'next/cache';
import { getIntroSignupsInternal, getIntroParentSignupsInternal } from '@/server/queries/intro/beheer-intro.queries';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import {
    introSignupSchema,
    introParentSignupSchema,
    type IntroSignup,
    type IntroParentSignup,
} from '@salvemundi/validations/schema/intro.zod';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFailureResult } from '@/server/actions/action-wrapper';
import { canExportFeature } from '@/shared/lib/permissions';
import { serializeCsvObjects, type CsvExportResult } from '@/shared/lib/utils/csv';
import { z } from 'zod';

export async function getIntroSignups(): Promise<IntroSignup[]> {
    await requireBeheerFeature('intro');
    const rows = await getIntroSignupsInternal();
    return rows.map((r) =>
        introSignupSchema.parse({
            ...r,
            id: Number(r.id),
            email: r.email || '',
        })
    );
}

const executeDeleteIntroSignup = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-signup.deleteIntroSignup',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.signup.deleted' },
    handler: async (id, ctx) => {
        await db.delete(schema.intro_signups).where(eq(schema.intro_signups.id, id));
        ctx.setAudit({
            resource: { type: 'intro_signup', id: String(id), label: `Intro-inschrijving #${id}` },
        });
        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function deleteIntroSignup(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteIntroSignup(id);
}

export async function getIntroParentSignups(): Promise<IntroParentSignup[]> {
    await requireBeheerFeature('intro');
    const rows = await getIntroParentSignupsInternal();
    return rows.map((r) =>
        introParentSignupSchema.parse({
            ...r,
            id: Number(r.id),
            email: r.email || '',
        })
    );
}

const executeDeleteIntroParentSignup = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-signup.deleteIntroParentSignup',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.parent_signup.deleted' },
    handler: async (id, ctx) => {
        await db.delete(schema.intro_parent_signups).where(eq(schema.intro_parent_signups.id, id));
        ctx.setAudit({
            resource: { type: 'intro_parent_signup', id: String(id), label: `Intro-ouderinschrijving #${id}` },
        });
        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function deleteIntroParentSignup(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteIntroParentSignup(id);
}

const executeUpdateIntroSignup = withBeheerAction<
    { id: number; data: Partial<{ [key: string]: unknown }> },
    { id: number; data: Partial<{ [key: string]: unknown }> },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-intro-signup.updateIntroSignup',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'intro.signup.updated' },
    handler: async ({ id, data }, ctx) => {
        const allowedFields = ['status', 'payment_status', 'is_member', 'notes', 'checked_in'];
        const filteredData = Object.fromEntries(
            Object.entries(data).filter(([key]) => allowedFields.includes(key))
        );

        if (Object.keys(filteredData).length === 0) {
            return { success: false, error: 'Geen geldige velden om bij te werken' };
        }

        await db.update(schema.intro_signups).set(filteredData).where(eq(schema.intro_signups.id, id));

        ctx.setAudit({
            resource: { type: 'intro_signup', id: String(id), label: `Intro-inschrijving #${id}` },
            after: {
                ...(filteredData.status !== undefined && { status: filteredData.status }),
                ...(filteredData.payment_status !== undefined && { payment_status: filteredData.payment_status }),
                ...(filteredData.is_member !== undefined && { is_member: filteredData.is_member }),
                ...(filteredData.checked_in !== undefined && { checked_in: filteredData.checked_in }),
            },
            metadata: { updated_fields: Object.keys(filteredData) },
        });

        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function updateIntroSignup(
    id: number,
    data: Partial<{ [key: string]: unknown }>
): Promise<{ success: boolean; error?: string }> {
    return executeUpdateIntroSignup({ id, data });
}

const executeUpdateIntroParentSignup = withBeheerAction<
    { id: number; data: Partial<{ [key: string]: unknown }> },
    { id: number; data: Partial<{ [key: string]: unknown }> },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-intro-signup.updateIntroParentSignup',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'intro.parent_signup.updated' },
    handler: async ({ id, data }, ctx) => {
        const allowedFields = ['status', 'payment_status', 'notes', 'checked_in'];
        const filteredData = Object.fromEntries(
            Object.entries(data).filter(([key]) => allowedFields.includes(key))
        );

        if (Object.keys(filteredData).length === 0) {
            return { success: false, error: 'Geen geldige velden om bij te werken' };
        }

        await db.update(schema.intro_parent_signups).set(filteredData).where(eq(schema.intro_parent_signups.id, id));

        ctx.setAudit({
            resource: { type: 'intro_parent_signup', id: String(id), label: `Intro-ouderinschrijving #${id}` },
            after: {
                ...(filteredData.status !== undefined && { status: filteredData.status }),
                ...(filteredData.payment_status !== undefined && { payment_status: filteredData.payment_status }),
                ...(filteredData.checked_in !== undefined && { checked_in: filteredData.checked_in }),
            },
            metadata: { updated_fields: Object.keys(filteredData) },
        });

        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function updateIntroParentSignup(
    id: number,
    data: Partial<{ [key: string]: unknown }>
): Promise<{ success: boolean; error?: string }> {
    return executeUpdateIntroParentSignup({ id, data });
}

const exportIntroSchema = z.object({
    type: z.enum(['signups', 'parents']),
});

type ExportIntroInput = z.input<typeof exportIntroSchema>;
type ExportIntroParsed = z.output<typeof exportIntroSchema>;

const executeExportIntroCsv = withBeheerAction<
    ExportIntroInput,
    ExportIntroParsed,
    CsvExportResult | ActionFailureResult
>({
    actionName: 'beheer-intro-signup.exportIntroCsvAction',
    feature: 'intro',
    requireLeader: true,
    leaderErrorMessage: 'Alleen de intro-commissieleiding, bestuur of ICT mogen introgegevens exporteren.',
    schema: exportIntroSchema,
    validationErrorMessage: 'Ongeldig exporttype.',
    fallbackErrorMessage: 'Exporteren van introgegevens mislukt.',
    audit: { action: 'intro.export.downloaded' },
    handler: async ({ type }, ctx) => {
        if (!canExportFeature(ctx.user.committees, 'intro')) {
            return {
                success: false,
                error: 'Alleen de intro-commissieleiding, bestuur of ICT mogen introgegevens exporteren.',
            };
        }

        const dateStr = new Date().toISOString().split('T')[0];

        if (type === 'signups') {
            const rows = await getIntroSignupsInternal();
            const data = rows.map((s) => ({
                Voornaam: s.first_name || '',
                Achternaam: s.last_name || '',
                Email: s.email || '',
                Telefoon: s.phone_number || '',
                Geboortedatum: s.date_of_birth || '',
                'Favoriete GIF': s.favorite_gif || '',
            }));
            const csv = serializeCsvObjects(data, {
                headers: ['Voornaam', 'Achternaam', 'Email', 'Telefoon', 'Geboortedatum', 'Favoriete GIF'],
            });
            const filename = `intro-aanmeldingen-${dateStr}.csv`;
            ctx.setAudit({
                resource: { type: 'intro_export', id: 'signups', label: 'Intro-aanmeldingen' },
                metadata: { export_type: 'signups', row_count: data.length },
            });
            return { success: true, csv, filename, rowCount: data.length };
        }

        const rows = await getIntroParentSignupsInternal();
        const data = rows.map((p) => ({
            Voornaam: p.first_name || '',
            Achternaam: p.last_name || '',
            Email: p.email || '',
            Telefoon: p.phone_number || '',
            Motivatie: p.motivation || '',
        }));
        const csv = serializeCsvObjects(data, {
            headers: ['Voornaam', 'Achternaam', 'Email', 'Telefoon', 'Motivatie'],
        });
        const filename = `intro-ouders-${dateStr}.csv`;
        ctx.setAudit({
            resource: { type: 'intro_export', id: 'parents', label: 'Intro-ouders' },
            metadata: { export_type: 'parents', row_count: data.length },
        });
        return { success: true, csv, filename, rowCount: data.length };
    },
});

export async function exportIntroCsvAction(
    type: 'signups' | 'parents'
): Promise<CsvExportResult | ActionFailureResult> {
    return executeExportIntroCsv({ type });
}
