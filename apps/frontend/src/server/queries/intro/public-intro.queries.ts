import 'server-only';

import {
    type IntroPlanningItem,
    type IntroConfidant,
    type IntroGalleryItem
} from '@salvemundi/validations/schema/intro.zod';
import { type WhatsAppGroup } from '@salvemundi/validations/schema/profiel.zod';
import { db, schema } from '@salvemundi/db';
import { eq, and } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import { safeConsoleError } from '@/server/utils/logger';
import {
    getIntroPlanningInternal,
    getIntroConfidantsInternal,
    getIntroGalleryInternal,
    getIntroPlanningImageInternal,
    getIntroInfoBookletInternal,
    incrementIntroQrScanCountInternal,
    getIntroSignupSettingsInternal,
    getIntroAttendanceVisibleInternal
} from '@/server/queries/intro/beheer-intro.queries';

export async function getIntroSettings(): Promise<{ show: boolean; disabled_message: string }> {
    try {
        const rows = await db
            .select({
                is_active: schema.feature_flags.is_active,
                message: schema.feature_flags.message
            })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.route_match, '/intro'))
            .limit(1);

        if (rows.length === 0) {
            return {
                show: false,
                disabled_message: 'De inschrijvingen voor de introweek zijn momenteel gesloten.'
            };
        }

        const data = rows[0];
        return {
            show: Boolean(data.is_active),
            disabled_message: data.message ?? 'De inschrijvingen voor de introweek zijn momenteel gesloten.'
        };
    } catch (error: unknown) {
        safeConsoleError('[public-intro.queries.ts][getIntroSettings] Error while fetching intro settings:', error);
        return { show: false, disabled_message: 'De inschrijvingen voor de introweek zijn momenteel gesloten.' };
    }
}

export async function getIntroSignupStatusPublic(): Promise<{ studentSignupsOpen: boolean; parentSignupsOpen: boolean }> {
    const settings = await getIntroSignupSettingsInternal();
    return {
        studentSignupsOpen: settings.student_signups_open,
        parentSignupsOpen: settings.parent_signups_open
    };
}

export async function getIntroPlanningPublic(): Promise<IntroPlanningItem[]> {
    return getIntroPlanningInternal();
}

export async function getIntroConfidantsPublic(): Promise<IntroConfidant[]> {
    return getIntroConfidantsInternal(true);
}

const getIntroGalleryCached = unstable_cache(
    async (): Promise<IntroGalleryItem[]> => {
        return getIntroGalleryInternal();
    },
    ['intro_gallery_cache'],
    { tags: ['intro_gallery'], revalidate: 3600 }
);

export async function getIntroGalleryPublic(): Promise<IntroGalleryItem[]> {
    return getIntroGalleryCached();
}

export async function getIntroInfoBookletPublic(): Promise<string | null> {
    return getIntroInfoBookletInternal();
}

export async function getIntroPlanningImagePublic(): Promise<string | null> {
    return getIntroPlanningImageInternal();
}

export async function incrementIntroQrScanCount(): Promise<number> {
    return incrementIntroQrScanCountInternal();
}

export async function getIntroGroupsAppLinks(): Promise<WhatsAppGroup[]> {
    try {
        return await db
            .select({
                id: schema.whatsapp_groups.id,
                name: schema.whatsapp_groups.name,
                description: schema.whatsapp_groups.description,
                invite_link: schema.whatsapp_groups.invite_link,
                is_active: schema.whatsapp_groups.is_active
            })
            .from(schema.whatsapp_groups)
            .where(
                and(
                    eq(schema.whatsapp_groups.is_active, true),
                    eq(schema.whatsapp_groups.requires_membership, false)
                )
            );
    } catch (error: unknown) {
        safeConsoleError('[public-intro.queries.ts][getIntroGroupsAppLinks] Error while fetching intro group links:', error);
        return [];
    }
}

export async function getIntroAttendanceVisible(): Promise<boolean> {
    return getIntroAttendanceVisibleInternal();
}
