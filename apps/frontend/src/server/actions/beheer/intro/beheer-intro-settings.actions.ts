'use server';

import 'server-only';
import { revalidatePath } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { asc, eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { toggleFeatureFlag } from '@/server/actions/beheer/beheer-utils.actions';
import { uploadFormDataFile } from '@/server/utils/media';
import {
    getIntroPlanningImageInternal,
    getIntroInfoBookletInternal,
    getIntroQrScanCountInternal,
    getIntroSignupSettingsInternal,
} from '@/server/queries/intro/beheer-intro.queries';

export async function toggleIntroVisibility(): Promise<{ success: boolean; show?: boolean; error?: string }> {
    return toggleFeatureFlag(
        '/intro',
        'Intro Inschrijving',
        'De intro-pagina is momenteel gesloten.',
        ['/beheer/intro'],
        { requireVisibilityPermission: false }
    );
}

export async function getIntroPlanningImage(): Promise<string | null> {
    await requireBeheerFeature('intro');
    return getIntroPlanningImageInternal();
}

async function setIntroSettingsField(field: 'planning_image' | 'info_booklet', value: string | null): Promise<void> {
    const rows = await db
        .select({ id: schema.intro_settings.id })
        .from(schema.intro_settings)
        .orderBy(asc(schema.intro_settings.id))
        .limit(1);

    if (rows.length > 0) {
        await db
            .update(schema.intro_settings)
            .set({ [field]: value, updated_at: new Date().toISOString() })
            .where(eq(schema.intro_settings.id, rows[0].id));
    } else {
        await db.insert(schema.intro_settings).values({ [field]: value });
    }

    revalidatePath('/beheer/intro');
    revalidatePath('/qr-code');
}

type IntroToggleField = 'attendance_visible' | 'student_signups_open' | 'parent_signups_open';

async function toggleIntroSettingFlag(field: IntroToggleField): Promise<{ oldStatus: boolean; newStatus: boolean }> {
    const rows = await db
        .select({
            id: schema.intro_settings.id,
            attendance_visible: schema.intro_settings.attendance_visible,
            student_signups_open: schema.intro_settings.student_signups_open,
            parent_signups_open: schema.intro_settings.parent_signups_open,
        })
        .from(schema.intro_settings)
        .orderBy(asc(schema.intro_settings.id))
        .limit(1);

    const oldStatus = rows.length > 0 ? !!rows[0][field] : false;
    const newStatus = !oldStatus;

    if (rows.length > 0) {
        await db
            .update(schema.intro_settings)
            .set({ [field]: newStatus, updated_at: new Date().toISOString() })
            .where(eq(schema.intro_settings.id, rows[0].id));
    } else {
        await db.insert(schema.intro_settings).values({ [field]: newStatus });
    }

    return { oldStatus, newStatus };
}

const executeToggleIntroAttendanceVisibility = withBeheerAction<
    void,
    void,
    { success: boolean; visible?: boolean; error?: string }
>({
    actionName: 'beheer-intro-settings.toggleIntroAttendanceVisibility',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'intro.settings.toggled' },
    handler: async (_input, ctx) => {
        const { oldStatus, newStatus } = await toggleIntroSettingFlag('attendance_visible');

        ctx.setAudit({
            resource: { type: 'intro_setting', id: 'attendance_visible', label: 'Intro aanwezigheid' },
            before: { attendance_visible: oldStatus },
            after: { attendance_visible: newStatus },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/profiel');
        return { success: true, visible: newStatus };
    },
});

export async function toggleIntroAttendanceVisibility(): Promise<{
    success: boolean;
    visible?: boolean;
    error?: string;
}> {
    return executeToggleIntroAttendanceVisibility(undefined);
}

const executeUploadIntroPlanningImage = withBeheerAction<
    FormData,
    FormData,
    { success: true; data: string } | { success: false; error: string }
>({
    actionName: 'beheer-intro-settings.uploadIntroPlanningImage',
    feature: 'intro',
    fallbackErrorMessage: 'Uploaden mislukt',
    audit: { action: 'intro.planning.image_uploaded' },
    handler: async (formData, ctx) => {
        const file = formData.get('image') as File | null;
        const result = await uploadFormDataFile(formData, 'image', 'image');
        if (result.success) {
            await setIntroSettingsField('planning_image', result.data);
            ctx.setAudit({
                resource: { type: 'intro_setting', id: 'planning_image', label: 'Intro planning-afbeelding' },
                after: {
                    asset_id: result.data,
                    file_name: file?.name ?? null,
                    file_size: file?.size ?? null,
                },
            });
        }
        return result;
    },
});

export async function uploadIntroPlanningImage(
    formData: FormData
): Promise<{ success: true; data: string } | { success: false; error: string }> {
    return executeUploadIntroPlanningImage(formData);
}

const executeRemoveIntroPlanningImage = withBeheerAction<void, void, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-settings.removeIntroPlanningImage',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.planning.image_removed' },
    handler: async (_input, ctx) => {
        await setIntroSettingsField('planning_image', null);
        ctx.setAudit({
            resource: { type: 'intro_setting', id: 'planning_image', label: 'Intro planning-afbeelding' },
            after: { planning_image: null },
        });
        return { success: true };
    },
});

export async function removeIntroPlanningImage(): Promise<{ success: boolean; error?: string }> {
    return executeRemoveIntroPlanningImage(undefined);
}

export async function getIntroInfoBooklet(): Promise<string | null> {
    await requireBeheerFeature('intro');
    return getIntroInfoBookletInternal();
}

const executeUploadIntroInfoBooklet = withBeheerAction<
    FormData,
    FormData,
    { success: true; data: string } | { success: false; error: string }
>({
    actionName: 'beheer-intro-settings.uploadIntroInfoBooklet',
    feature: 'intro',
    fallbackErrorMessage: 'Uploaden mislukt',
    audit: { action: 'intro.booklet.uploaded' },
    handler: async (formData, ctx) => {
        const file = formData.get('document') as File | null;
        const result = await uploadFormDataFile(formData, 'document', 'document');
        if (result.success) {
            await setIntroSettingsField('info_booklet', result.data);
            ctx.setAudit({
                resource: { type: 'intro_setting', id: 'info_booklet', label: 'Intro informatieboekje' },
                after: {
                    asset_id: result.data,
                    file_name: file?.name ?? null,
                    file_size: file?.size ?? null,
                },
            });
        }
        return result;
    },
});

export async function uploadIntroInfoBooklet(
    formData: FormData
): Promise<{ success: true; data: string } | { success: false; error: string }> {
    return executeUploadIntroInfoBooklet(formData);
}

const executeRemoveIntroInfoBooklet = withBeheerAction<void, void, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-settings.removeIntroInfoBooklet',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.booklet.removed' },
    handler: async (_input, ctx) => {
        await setIntroSettingsField('info_booklet', null);
        ctx.setAudit({
            resource: { type: 'intro_setting', id: 'info_booklet', label: 'Intro informatieboekje' },
            after: { info_booklet: null },
        });
        return { success: true };
    },
});

export async function removeIntroInfoBooklet(): Promise<{ success: boolean; error?: string }> {
    return executeRemoveIntroInfoBooklet(undefined);
}

export async function getIntroQrScanCount(): Promise<number> {
    await requireBeheerFeature('intro');
    return getIntroQrScanCountInternal();
}

export async function getIntroSignupSettings(): Promise<{
    student_signups_open: boolean;
    parent_signups_open: boolean;
}> {
    await requireBeheerFeature('intro');
    return getIntroSignupSettingsInternal();
}

const executeToggleIntroStudentSignups = withBeheerAction<
    void,
    void,
    { success: boolean; open?: boolean; error?: string }
>({
    actionName: 'beheer-intro-settings.toggleIntroStudentSignups',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'intro.settings.toggled' },
    handler: async (_input, ctx) => {
        const { oldStatus, newStatus } = await toggleIntroSettingFlag('student_signups_open');

        ctx.setAudit({
            resource: { type: 'intro_setting', id: 'student_signups_open', label: 'Intro studentinschrijvingen' },
            before: { student_signups_open: oldStatus },
            after: { student_signups_open: newStatus },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/intro');
        return { success: true, open: newStatus };
    },
});

export async function toggleIntroStudentSignups(): Promise<{
    success: boolean;
    open?: boolean;
    error?: string;
}> {
    return executeToggleIntroStudentSignups(undefined);
}

const executeToggleIntroParentSignups = withBeheerAction<
    void,
    void,
    { success: boolean; open?: boolean; error?: string }
>({
    actionName: 'beheer-intro-settings.toggleIntroParentSignups',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'intro.settings.toggled' },
    handler: async (_input, ctx) => {
        const { oldStatus, newStatus } = await toggleIntroSettingFlag('parent_signups_open');

        ctx.setAudit({
            resource: { type: 'intro_setting', id: 'parent_signups_open', label: 'Intro ouderinschrijvingen' },
            before: { parent_signups_open: oldStatus },
            after: { parent_signups_open: newStatus },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/intro');
        return { success: true, open: newStatus };
    },
});

export async function toggleIntroParentSignups(): Promise<{
    success: boolean;
    open?: boolean;
    error?: string;
}> {
    return executeToggleIntroParentSignups(undefined);
}
