'use server';

import 'server-only';
import { db, schema } from '@salvemundi/db';
import { eq, and } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { uploadDocumentToDirectus } from '@/server/utils/media';
import { ndaSignatureLayoutSchema, type NdaSignatureLayout } from '@salvemundi/validations';
import {
    getNdaOverviewInternal,
    getCommitteeNdaDetailInternal,
    type NdaCommitteeOverview,
    type NdaCommitteeDetail,
} from '@/server/queries/nda/beheer-nda.queries';

type SimpleNdaResult = { success: true } | { success: false; error: string };

export async function getNdaOverview(): Promise<NdaCommitteeOverview[]> {
    await requireBeheerFeature('nda');
    return getNdaOverviewInternal();
}

export async function getCommitteeNdaDetail(committeeId: number): Promise<NdaCommitteeDetail | null> {
    await requireBeheerFeature('nda');
    return getCommitteeNdaDetailInternal(committeeId);
}

const executeUploadNdaTemplate = withBeheerAction<
    { committeeId: number; formData: FormData },
    { committeeId: number; formData: FormData },
    SimpleNdaResult
>({
    actionName: 'beheer-nda-templates.uploadNdaTemplate',
    feature: 'nda',
    fallbackErrorMessage: 'Opslaan van de NDA mislukt',
    audit: { action: 'nda.template.uploaded' },
    handler: async ({ committeeId, formData }, ctx) => {
        const file = formData.get('document') as File | null;
        const uploadResult = await uploadDocumentToDirectus(file);
        if (!uploadResult.success) {
            return { success: false, error: uploadResult.error };
        }
        if (!uploadResult.id) {
            return { success: false, error: 'Geen bestand gevonden in upload.' };
        }

        const year = new Date().getFullYear();

        const existing = await db
            .select()
            .from(schema.nda_templates)
            .where(and(eq(schema.nda_templates.committee_id, committeeId), eq(schema.nda_templates.year, year)))
            .limit(1);

        let templateId: number | undefined;
        if (existing.length > 0) {
            if (existing[0].status !== 'draft') {
                return {
                    success: false,
                    error: `Er is al een getekende NDA voor ${year} bij deze commissie. Deze kan niet meer vervangen worden.`,
                };
            }
            templateId = existing[0].id;
            await db
                .update(schema.nda_templates)
                .set({ document: uploadResult.id, signature_layout: null, updated_at: new Date().toISOString() })
                .where(eq(schema.nda_templates.id, existing[0].id));
        } else {
            const inserted = await db
                .insert(schema.nda_templates)
                .values({
                    committee_id: committeeId,
                    year,
                    document: uploadResult.id,
                    status: 'draft',
                    user_created: ctx.userId,
                })
                .returning({ id: schema.nda_templates.id });
            templateId = inserted[0]?.id;
        }

        ctx.setAudit({
            resource: {
                type: 'nda_template',
                id: templateId ? String(templateId) : `${committeeId}:${year}`,
                label: `NDA commissie #${committeeId} (${year})`,
            },
            before: existing[0] ? { document: existing[0].document } : undefined,
            after: { document: uploadResult.id, year, status: 'draft' },
            metadata: {
                committee_id: committeeId,
                year,
                file_name: file?.name ?? null,
                file_size: file?.size ?? null,
            },
        });

        revalidatePath(`/beheer/nda/${committeeId}`);
        revalidatePath('/beheer/nda');
        return { success: true };
    },
});

export async function uploadNdaTemplate(committeeId: number, formData: FormData): Promise<SimpleNdaResult> {
    return executeUploadNdaTemplate({ committeeId, formData });
}

const executeSaveNdaSignatureLayout = withBeheerAction<
    { templateId: number; layout: NdaSignatureLayout },
    { templateId: number; layout: NdaSignatureLayout },
    SimpleNdaResult
>({
    actionName: 'beheer-nda-templates.saveNdaSignatureLayout',
    feature: 'nda',
    fallbackErrorMessage: 'Opslaan van de handtekeningplek mislukt',
    audit: { action: 'nda.template.layout_saved' },
    handler: async ({ templateId, layout }, ctx) => {
        const parsed = ndaSignatureLayoutSchema.safeParse(layout);
        if (!parsed.success) {
            return { success: false, error: 'Ongeldige handtekeningplek' };
        }

        const templateRows = await db
            .select()
            .from(schema.nda_templates)
            .where(eq(schema.nda_templates.id, templateId))
            .limit(1);
        if (templateRows.length === 0) {
            return { success: false, error: 'NDA-template niet gevonden' };
        }
        const template = templateRows[0];
        if (!template.document) {
            return { success: false, error: 'Upload eerst een NDA-document voordat je de handtekeningplek instelt' };
        }

        await db
            .update(schema.nda_templates)
            .set({
                signature_layout: parsed.data,
                updated_at: new Date().toISOString(),
            })
            .where(eq(schema.nda_templates.id, templateId));

        ctx.setAudit({
            resource: {
                type: 'nda_template',
                id: String(templateId),
                label: `NDA commissie #${template.committee_id} (${template.year})`,
            },
            after: { has_signature_layout: true },
            metadata: { committee_id: template.committee_id, year: template.year },
        });

        revalidatePath(`/beheer/nda/${template.committee_id}`);
        return { success: true };
    },
});

export async function saveNdaSignatureLayout(
    templateId: number,
    layout: NdaSignatureLayout
): Promise<SimpleNdaResult> {
    return executeSaveNdaSignatureLayout({ templateId, layout });
}

const executeConfirmNdaTemplateReady = withBeheerAction<number, number, SimpleNdaResult>({
    actionName: 'beheer-nda-templates.confirmNdaTemplateReady',
    feature: 'nda',
    fallbackErrorMessage: 'Bevestigen mislukt',
    audit: { action: 'nda.template.confirmed' },
    handler: async (templateId, ctx) => {
        const templateRows = await db
            .select()
            .from(schema.nda_templates)
            .where(eq(schema.nda_templates.id, templateId))
            .limit(1);
        if (templateRows.length === 0) {
            return { success: false, error: 'NDA-template niet gevonden' };
        }
        const template = templateRows[0];
        if (template.status !== 'draft' || !template.document) {
            return { success: false, error: 'Deze NDA is al bevestigd of er is nog geen document geüpload' };
        }
        if (!template.signature_layout) {
            return {
                success: false,
                error: 'Stel eerst de handtekeningplek voor het commissielid in voordat je bevestigt',
            };
        }

        await db
            .update(schema.nda_templates)
            .set({
                status: 'signed',
                secretary_user_id: ctx.userId,
                secretary_signed_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            })
            .where(eq(schema.nda_templates.id, templateId));

        ctx.setAudit({
            resource: {
                type: 'nda_template',
                id: String(templateId),
                label: `NDA commissie #${template.committee_id} (${template.year})`,
            },
            before: { status: template.status },
            after: { status: 'signed', secretary_user_id: ctx.userId },
            metadata: { committee_id: template.committee_id, year: template.year },
        });

        revalidatePath(`/beheer/nda/${template.committee_id}`);
        revalidatePath('/beheer/nda');
        return { success: true };
    },
});

export async function confirmNdaTemplateReady(templateId: number): Promise<SimpleNdaResult> {
    return executeConfirmNdaTemplateReady(templateId);
}
