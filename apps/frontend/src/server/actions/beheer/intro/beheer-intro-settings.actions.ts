'use server';

import 'server-only';
import { revalidateTag, revalidatePath } from "next/cache";
import { getRedis } from '@/server/auth/redis-client';
import { FLAGS_CACHE_KEY, isAccEnvironment } from '@/lib/config/feature-flags';
import { db, schema } from '@salvemundi/db';
import { asc, eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { safeConsoleError } from '@/server/utils/logger';
import { uploadFormDataFile } from '@/server/utils/media';
import { getIntroPlanningImageInternal, getIntroInfoBookletInternal, getIntroQrScanCountInternal, getIntroSignupSettingsInternal } from '@/server/queries/intro/beheer-intro.queries';


export async function toggleIntroVisibility(): Promise<{ success: boolean; show?: boolean; error?: string }> {
    await requireBeheerFeature('intro');
    if (isAccEnvironment()) {
        return { success: false, error: 'Op de acceptatie-omgeving staan alle modules altijd aan.' };
    }
    const route = '/intro';

    try {
        const rows = await db.select({
            id: schema.feature_flags.id,
            is_active: schema.feature_flags.is_active
        }).from(schema.feature_flags)
        .where(eq(schema.feature_flags.route_match, route))
        .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].is_active : true;
        const newStatus = !oldStatus;

        if (rows.length > 0) {
            await db.update(schema.feature_flags).set({ is_active: newStatus }).where(eq(schema.feature_flags.id, rows[0].id));
        } else {
            await db.insert(schema.feature_flags).values({
                name: 'Intro Inschrijving',
                route_match: route,
                is_active: newStatus
            });
        }

        try {
            const redis = await getRedis();
            await redis.del(FLAGS_CACHE_KEY);
        } catch (error) {
            safeConsoleError(`[intro-settings.actions.ts][toggleIntroVisibility] Failed to delete feature flag cache:`, error);
        }

        await new Promise(resolve => setTimeout(resolve, 1000));

        revalidateTag('feature_flags', 'max');
        revalidatePath('/', 'layout');
        revalidatePath('/beheer/intro');

        try {
            const redis = await getRedis();
            await redis.del(FLAGS_CACHE_KEY);
        } catch (error) {
            safeConsoleError(`[intro-settings.actions.ts][toggleIntroVisibility] Failed to delete feature flag cache:`, error);
        }

        return { success: true, show: newStatus };
    } catch (error) {
        safeConsoleError(`[intro-settings.actions.ts][toggleIntroVisibility] Failed to toggle intro visibility:`, error);
        return { success: false, error: 'Bijwerken mislukt' };
    }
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
        await db.update(schema.intro_settings).set({ [field]: value, updated_at: new Date().toISOString() }).where(eq(schema.intro_settings.id, rows[0].id));
    } else {
        await db.insert(schema.intro_settings).values({ [field]: value });
    }

    revalidatePath('/beheer/intro');
    revalidatePath('/qr-code');
}

export async function toggleIntroAttendanceVisibility(): Promise<{ success: boolean; visible?: boolean; error?: string }> {
    await requireBeheerFeature('intro');
    try {
        const rows = await db
            .select({ id: schema.intro_settings.id, attendance_visible: schema.intro_settings.attendance_visible })
            .from(schema.intro_settings)
            .orderBy(asc(schema.intro_settings.id))
            .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].attendance_visible : false;
        const newStatus = !oldStatus;

        if (rows.length > 0) {
            await db.update(schema.intro_settings).set({ attendance_visible: newStatus, updated_at: new Date().toISOString() }).where(eq(schema.intro_settings.id, rows[0].id));
        } else {
            await db.insert(schema.intro_settings).values({ attendance_visible: newStatus });
        }

        revalidatePath('/beheer/intro');
        revalidatePath('/profiel');
        return { success: true, visible: newStatus };
    } catch (error) {
        safeConsoleError(`[intro-settings.actions.ts][toggleIntroAttendanceVisibility] Failed to toggle attendance visibility:`, error);
        return { success: false, error: 'Bijwerken mislukt' };
    }
}

export async function uploadIntroPlanningImage(formData: FormData): Promise<{ success: true; data: string } | { success: false; error: string }> {
    await requireBeheerFeature('intro');
    const result = await uploadFormDataFile(formData, 'image', 'image');
    if (result.success) {
        await setIntroSettingsField('planning_image', result.data);
    }
    return result;
}

export async function removeIntroPlanningImage(): Promise<{ success: boolean; error?: string }> {
    await requireBeheerFeature('intro');
    try {
        await setIntroSettingsField('planning_image', null);
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[beheer-intro-settings.actions.ts][removeIntroPlanningImage] Failed to remove image:', error);
        return { success: false, error: 'Verwijderen mislukt' };
    }
}

export async function getIntroInfoBooklet(): Promise<string | null> {
    await requireBeheerFeature('intro');
    return getIntroInfoBookletInternal();
}

export async function uploadIntroInfoBooklet(formData: FormData): Promise<{ success: true; data: string } | { success: false; error: string }> {
    await requireBeheerFeature('intro');
    const result = await uploadFormDataFile(formData, 'document', 'document');
    if (result.success) {
        await setIntroSettingsField('info_booklet', result.data);
    }
    return result;
}

export async function removeIntroInfoBooklet(): Promise<{ success: boolean; error?: string }> {
    await requireBeheerFeature('intro');
    try {
        await setIntroSettingsField('info_booklet', null);
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[beheer-intro-settings.actions.ts][removeIntroInfoBooklet] Failed to remove document:', error);
        return { success: false, error: 'Verwijderen mislukt' };
    }
}

export async function getIntroQrScanCount(): Promise<number> {
    await requireBeheerFeature('intro');
    return getIntroQrScanCountInternal();
}

export async function getIntroSignupSettings(): Promise<{ student_signups_open: boolean; parent_signups_open: boolean }> {
    await requireBeheerFeature('intro');
    return getIntroSignupSettingsInternal();
}

export async function toggleIntroStudentSignups(): Promise<{ success: boolean; open?: boolean; error?: string }> {
    await requireBeheerFeature('intro');
    try {
        const rows = await db
            .select({ id: schema.intro_settings.id, student_signups_open: schema.intro_settings.student_signups_open })
            .from(schema.intro_settings)
            .orderBy(asc(schema.intro_settings.id))
            .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].student_signups_open : false;
        const newStatus = !oldStatus;

        if (rows.length > 0) {
            await db.update(schema.intro_settings).set({ student_signups_open: newStatus, updated_at: new Date().toISOString() }).where(eq(schema.intro_settings.id, rows[0].id));
        } else {
            await db.insert(schema.intro_settings).values({ student_signups_open: newStatus });
        }

        revalidatePath('/beheer/intro');
        revalidatePath('/intro');
        return { success: true, open: newStatus };
    } catch (error) {
        safeConsoleError(`[intro-settings.actions.ts][toggleIntroStudentSignups] Failed to toggle student signups:`, error);
        return { success: false, error: 'Bijwerken mislukt' };
    }
}

export async function toggleIntroParentSignups(): Promise<{ success: boolean; open?: boolean; error?: string }> {
    await requireBeheerFeature('intro');
    try {
        const rows = await db
            .select({ id: schema.intro_settings.id, parent_signups_open: schema.intro_settings.parent_signups_open })
            .from(schema.intro_settings)
            .orderBy(asc(schema.intro_settings.id))
            .limit(1);

        const oldStatus = rows.length > 0 ? !!rows[0].parent_signups_open : false;
        const newStatus = !oldStatus;

        if (rows.length > 0) {
            await db.update(schema.intro_settings).set({ parent_signups_open: newStatus, updated_at: new Date().toISOString() }).where(eq(schema.intro_settings.id, rows[0].id));
        } else {
            await db.insert(schema.intro_settings).values({ parent_signups_open: newStatus });
        }

        revalidatePath('/beheer/intro');
        revalidatePath('/intro');
        return { success: true, open: newStatus };
    } catch (error) {
        safeConsoleError(`[intro-settings.actions.ts][toggleIntroParentSignups] Failed to toggle parent signups:`, error);
        return { success: false, error: 'Bijwerken mislukt' };
    }
}

