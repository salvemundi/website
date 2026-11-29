'use server';

import { db, schema } from '@salvemundi/db';
import { eq, inArray, not } from 'drizzle-orm';
import { enforceFeatureAccess } from '@/server/actions/beheer/beheer-utils.actions';
import { revalidatePath } from 'next/cache';
import { safeConsoleError } from '@/server/utils/logger';

export type AutomationSetting = {
    id: string;
    name: string;
    isActive: boolean;
    description: string;
};

const AUTOMATION_FLAGS = ['mail_expiry_check', 'mail_event_reminders', 'auto_sync_nightly', 'auto_upn_conversion', 'mc_whitelist_sync'];

export async function getSystemAutomationSettings(): Promise<{ success: boolean; settings?: AutomationSetting[]; error?: string }> {
    await enforceFeatureAccess('sync');

    try {
        const rows = await db.select({
            name: schema.feature_flags.name,
            route_match: schema.feature_flags.route_match,
            is_active: schema.feature_flags.is_active,
            message: schema.feature_flags.message
        }).from(schema.feature_flags)
        .where(inArray(schema.feature_flags.route_match, AUTOMATION_FLAGS));

        const foundFlags = rows.map((r) => r.route_match);
        if (!foundFlags.includes('auto_sync_nightly')) {
            await db.insert(schema.feature_flags).values({
                name: 'Nachtelijke Azure Sync',
                route_match: 'auto_sync_nightly',
                is_active: false,
                message: 'Synchroniseert elke nacht om 03:00 alle Azure leden en groepen.'
            }).onConflictDoNothing();
            rows.push({
                name: 'Nachtelijke Azure Sync',
                route_match: 'auto_sync_nightly',
                is_active: false,
                message: 'Synchroniseert elke nacht om 03:00 alle Azure leden en groepen.'
            });
        }

        if (!foundFlags.includes('auto_upn_conversion')) {
            await db.insert(schema.feature_flags).values({
                name: 'Automatische UPN Conversie',
                route_match: 'auto_upn_conversion',
                is_active: true,
                message: 'Zet e-maildomeinen automatisch om naar @salvemundi.nl voor commissieleden (met 2 dagen vertraging).'
            }).onConflictDoNothing();
            rows.push({
                name: 'Automatische UPN Conversie',
                route_match: 'auto_upn_conversion',
                is_active: true,
                message: 'Zet e-maildomeinen automatisch om naar @salvemundi.nl voor commissieleden (met 2 dagen vertraging).'
            });
        }

        if (!foundFlags.includes('mc_whitelist_sync')) {
            const mcWhitelistFlag = {
                name: 'Minecraft Whitelist Sync',
                route_match: 'mc_whitelist_sync',
                is_active: false,
                message: 'Synchroniseert elke ochtend om 07:30 de Minecraft-whitelist: leden met een geldig lidmaatschap worden toegevoegd, verlopen leden verwijderd. De eerste run synchroniseert alle bestaande accounts.'
            };
            await db.insert(schema.feature_flags).values(mcWhitelistFlag).onConflictDoNothing();
            rows.push(mcWhitelistFlag);
        }

        return {
            success: true,
            settings: rows.map((r) => ({
                id: r.route_match,
                name: r.name,
                isActive: r.is_active,
                description: r.message || ''
            }))
        };
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[beheer-automation.actions.ts][getSystemAutomationSettings] ', `Failed to fetch settings: ${typedError.message}`);
        return { success: false, error: 'Ophalen automatisering instellingen mislukt' };
    }
}

export async function toggleAutomationSetting(key: string) {
    await enforceFeatureAccess('sync');

    try {
        await db.update(schema.feature_flags)
            .set({ is_active: not(schema.feature_flags.is_active) })
            .where(eq(schema.feature_flags.route_match, key));

        revalidatePath('/beheer/services');
        revalidatePath('/beheer/mail');
        return { success: true };
    } catch {
        return { success: false, error: 'Bijwerken instelling mislukt' };
    }
}
