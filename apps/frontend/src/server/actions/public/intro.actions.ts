'use server';

import {
    introSignupFormSchema,
    introParentSignupFormSchema,
    type IntroSignupForm,
    type IntroParentSignupForm,
    type IntroPlanningItem,
    type IntroConfidant,
    type IntroGalleryItem
} from '@salvemundi/validations/schema/intro.zod';
import { type WhatsAppGroup } from '@salvemundi/validations/schema/profiel.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { db, schema } from '@salvemundi/db';
import { eq, and } from 'drizzle-orm';
import { revalidatePath, unstable_cache } from 'next/cache';

import { normalizeDate } from '@/lib/utils/date-utils';
import { safeConsoleError } from '@/server/utils/logger';
import { getIntroPlanningInternal, getIntroConfidantsInternal, getIntroGalleryInternal, getIntroPlanningImageInternal, getIntroInfoBookletInternal, incrementIntroQrScanCountInternal, getIntroSignupSettingsInternal } from '@/server/queries/intro/beheer-intro.queries';




interface ParentSignupRecord {
    id: number;
    user_id: string | null;
    email: string | null;
}

const getMailUrl = () => process.env.MAIL_SERVICE_URL;

const getServiceHeaders = (): HeadersInit => {
    const token = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    if (!token) throw new Error('INTERNAL_SERVICE_TOKEN is missing');
    return {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
    };
};

export async function getIntroSettings() {
    try {
        const rows = await db.select({
            is_active: schema.feature_flags.is_active,
            message: schema.feature_flags.message
        }).from(schema.feature_flags)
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
            show: data.is_active,
            disabled_message: data.message ?? 'De inschrijvingen voor de introweek zijn momenteel gesloten.'
        };
    } catch (error: unknown) {
        safeConsoleError(`[intro.actions.ts][getIntroSettings] Error while fetching intro settings:`, error);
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

export async function hasParentSignup(): Promise<boolean> {
    const check = await checkParentSignupInternal();
    return check.exists;
}

async function checkParentSignupInternal(): Promise<{ exists: boolean; record?: ParentSignupRecord }> {
    const session = await getEnrichedSession();

    if (!session?.user) return { exists: false };

    try {
        const signups = await db.query.intro_parent_signups.findMany({
            where: eq(schema.intro_parent_signups.user_id, session.user.id),
            columns: { id: true, user_id: true, email: true },
            limit: 1
        });

        if (signups.length > 0 && signups[0]) {
            return { exists: true, record: signups[0] };
        }

        return { exists: false };
    } catch (error: unknown) {
        safeConsoleError('[intro.actions.ts][checkParentSignupInternal] DB check failed:', error);
        throw error;
    }
}

export async function submitIntroSignup(data: IntroSignupForm): Promise<{ success: boolean; error?: string }> {
    const settings = await getIntroSignupSettingsInternal();
    if (!settings.student_signups_open) {
        return { success: false, error: 'De inschrijvingen voor intro leden zijn momenteel gesloten.' };
    }

    const normalizedGeboorte = normalizeDate(data.geboortedatum);
    data.geboortedatum = normalizedGeboorte ?? data.geboortedatum;

    const parsed = introSignupFormSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: 'Validatie mislukt' };
    }


    const { checkRateLimit } = await import('@/server/utils/ratelimit');
    const rateLimitResult = await checkRateLimit('intro-signup', 3, 300, 'Te veel aanmeldingen vanaf dit IP-adres. Probeer het later opnieuw.');
    if (!rateLimitResult.success) return rateLimitResult;

    if (parsed.data.website) {
        return { success: true };
    }

    const payload = {
        first_name: parsed.data.voornaam,
        last_name: parsed.data.achternaam,
        date_of_birth: parsed.data.geboortedatum,
        email: parsed.data.email,
        phone_number: parsed.data.telefoonnummer,
        favorite_gif: parsed.data.favorieteGif || null
    };

    try {
        await db.insert(schema.intro_signups).values(payload);
    } catch (error: unknown) {
        safeConsoleError(`[intro.actions.ts][submitIntroSignup] Error while submitting intro signup:`, error);
        throw new Error('Er is een fout opgetreden bij je inschrijving');
    }

    fetch(`${getMailUrl()}/api/mail/send`, {
        method: 'POST',
        headers: getServiceHeaders(),
        body: JSON.stringify({
            templateId: 'intro-signup',
            to: payload.email,
            data: {
                firstName: payload.first_name,
                lastName: payload.last_name,
                phone: payload.phone_number
            }
        })
    }).catch((error: unknown) => {
        safeConsoleError(`[intro.actions.ts][submitIntroSignup] Error while triggering mail microservice:`, error);
    });
    return { success: true };
}

export async function submitIntroParentSignup(data: IntroParentSignupForm): Promise<{ success: boolean; error?: string }> {
    const session = await getEnrichedSession();

    if (!session?.user) {
        return { success: false, error: 'Je moet ingelogd zijn als lid om je aan te melden als Intro Ouder' };
    }

    const settings = await getIntroSignupSettingsInternal();
    if (!settings.parent_signups_open) {
        return { success: false, error: 'De inschrijvingen voor intro ouders zijn momenteel gesloten.' };
    }

    const check = await checkParentSignupInternal();
    if (check.exists && check.record) {
        return { success: true };
    }


    const { checkRateLimit } = await import('@/server/utils/ratelimit');
    const rateLimitResult = await checkRateLimit('intro-parent-signup', 3, 300, 'Te veel aanmeldingen. Probeer het over een paar minuten opnieuw.');
    if (!rateLimitResult.success) return rateLimitResult;

    const parsed = introParentSignupFormSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: 'Validatie mislukt' };
    }

    const rawName = session.user.name;
    const nameParts = rawName.split(' ');

    const payload = {
        user_id: session.user.id,
        first_name: nameParts[0] || rawName,
        last_name: nameParts.slice(1).join(' '),
        email: session.user.email,
        phone_number: parsed.data.telefoonnummer,
        motivation: parsed.data.motivation,
        availability: []
    };

    try {
        await db.insert(schema.intro_parent_signups).values(payload);
        revalidatePath('/beheer/intro');
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[intro.actions.ts][submitIntroParentSignup] Error details:', error);
        return { success: false, error: 'Er is een fout opgetreden bij uw aanmelding' };
    }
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
        const rows = await db.select({
            id: schema.whatsapp_groups.id,
            name: schema.whatsapp_groups.name,
            description: schema.whatsapp_groups.description,
            invite_link: schema.whatsapp_groups.invite_link,
            is_active: schema.whatsapp_groups.is_active
        }).from(schema.whatsapp_groups)
        .where(and(
            eq(schema.whatsapp_groups.is_active, true),
            eq(schema.whatsapp_groups.requires_membership, false)
        ));
        return rows;
    } catch (error: unknown) {
        safeConsoleError('[intro.actions.ts][getIntroGroupsAppLinks] Error while fetching intro group links:', error);
        return [];
    }
}