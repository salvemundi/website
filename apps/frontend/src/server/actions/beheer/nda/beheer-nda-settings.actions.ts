'use server';

import 'server-only';
import { db, schema } from '@salvemundi/db';
import { asc, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import {
    getNdaSettingsInternal,
    getBestuurMembersInternal,
    type NdaSettingsInternal,
    type NdaCommitteeMember,
} from '@/server/queries/nda/beheer-nda.queries';

export async function getNdaSettings(): Promise<NdaSettingsInternal> {
    await requireBeheerFeature('nda');
    return getNdaSettingsInternal();
}

export async function getBestuurMembersForSecretaryPicker(): Promise<NdaCommitteeMember[]> {
    await requireBeheerFeature('nda');
    return getBestuurMembersInternal();
}

async function upsertNdaSettings(fields: Partial<typeof schema.nda_settings.$inferInsert>): Promise<void> {
    const rows = await db
        .select({ id: schema.nda_settings.id })
        .from(schema.nda_settings)
        .orderBy(asc(schema.nda_settings.id))
        .limit(1);

    if (rows.length > 0) {
        await db
            .update(schema.nda_settings)
            .set({ ...fields, updated_at: new Date().toISOString() })
            .where(eq(schema.nda_settings.id, rows[0].id));
    } else {
        await db.insert(schema.nda_settings).values(fields);
    }
}

const executeSetNdaSecretary = withBeheerAction<string, string, { success: boolean; error?: string }>({
    actionName: 'beheer-nda-settings.setNdaSecretary',
    feature: 'nda',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'nda.settings.secretary_updated' },
    handler: async (userId, ctx) => {
        const previous = await getNdaSettingsInternal();
        await upsertNdaSettings({ secretary_user_id: userId });

        ctx.setAudit({
            resource: { type: 'nda_settings', id: 'global', label: 'NDA-secretaris' },
            before: { secretary_user_id: previous.secretaryUserId },
            after: { secretary_user_id: userId || null },
        });

        revalidatePath('/beheer/nda');
        return { success: true };
    },
});

export async function setNdaSecretary(userId: string): Promise<{ success: boolean; error?: string }> {
    return executeSetNdaSecretary(userId);
}

const executeSetNdaSystemActive = withBeheerAction<
    boolean,
    boolean,
    { success: boolean; active?: boolean; error?: string }
>({
    actionName: 'beheer-nda-settings.setNdaSystemActive',
    feature: 'nda',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'nda.settings.status_toggled' },
    handler: async (active, ctx) => {
        const previous = await getNdaSettingsInternal();
        await upsertNdaSettings({ is_active: active });

        ctx.setAudit({
            resource: { type: 'nda_settings', id: 'global', label: 'NDA-systeem' },
            before: { is_active: previous.isActive },
            after: { is_active: active },
        });

        revalidatePath('/beheer/nda');
        revalidatePath('/profiel');
        revalidatePath('/profiel/nda');
        return { success: true, active };
    },
});

export async function setNdaSystemActive(
    active: boolean
): Promise<{ success: boolean; active?: boolean; error?: string }> {
    return executeSetNdaSystemActive(active);
}
