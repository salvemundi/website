'use server';

import { db, schema } from '@salvemundi/db';
import { eq, inArray, not } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { withBeheerAction } from '@/server/actions/action-wrapper';

export type AutomationSetting = {
    id: string;
    name: string;
    isActive: boolean;
    description: string;
};

const AUTOMATION_FLAGS = [
    'mail_expiry_check',
    'mail_event_reminders',
    'auto_sync_nightly',
    'auto_upn_conversion',
    'mc_whitelist_sync',
];

const executeGetSystemAutomationSettings = withBeheerAction<
    void,
    void,
    { success: boolean; settings?: AutomationSetting[]; error?: string }
>({
    actionName: 'beheer-automation.getSystemAutomationSettings',
    feature: 'sync',
    fallbackErrorMessage: 'Ophalen automatisering instellingen mislukt',
    audit: false,
    handler: async () => {
        const rows = await db
            .select({
                name: schema.feature_flags.name,
                route_match: schema.feature_flags.route_match,
                is_active: schema.feature_flags.is_active,
                message: schema.feature_flags.message,
            })
            .from(schema.feature_flags)
            .where(inArray(schema.feature_flags.route_match, AUTOMATION_FLAGS));

        const foundFlags = rows.map((r) => r.route_match);
        if (!foundFlags.includes('auto_sync_nightly')) {
            const flag = {
                name: 'Nachtelijke Azure Sync',
                route_match: 'auto_sync_nightly',
                is_active: false,
                message: 'Synchroniseert elke nacht om 03:00 alle Azure leden en groepen.',
            };
            await db.insert(schema.feature_flags).values(flag).onConflictDoNothing();
            rows.push(flag);
        }

        if (!foundFlags.includes('auto_upn_conversion')) {
            const flag = {
                name: 'Automatische UPN Conversie',
                route_match: 'auto_upn_conversion',
                is_active: true,
                message: 'Zet e-maildomeinen automatisch om naar @salvemundi.nl voor commissieleden (met 2 dagen vertraging).',
            };
            await db.insert(schema.feature_flags).values(flag).onConflictDoNothing();
            rows.push(flag);
        }

        if (!foundFlags.includes('mc_whitelist_sync')) {
            const mcWhitelistFlag = {
                name: 'Minecraft Whitelist Sync',
                route_match: 'mc_whitelist_sync',
                is_active: false,
                message:
                    'Synchroniseert elke ochtend om 07:30 de Minecraft-whitelist: leden met een geldig lidmaatschap worden toegevoegd, verlopen leden verwijderd. De eerste run synchroniseert alle bestaande accounts.',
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
                description: r.message || '',
            })),
        };
    },
});

export async function getSystemAutomationSettings(): Promise<{
    success: boolean;
    settings?: AutomationSetting[];
    error?: string;
}> {
    return executeGetSystemAutomationSettings(undefined);
}

const executeToggleAutomationSetting = withBeheerAction<
    string,
    string,
    { success: boolean; error?: string }
>({
    actionName: 'beheer-automation.toggleAutomationSetting',
    feature: 'sync',
    fallbackErrorMessage: 'Bijwerken instelling mislukt',
    audit: { action: 'systeem.automation.toggled' },
    handler: async (key, ctx) => {
        const existing = await db
            .select({
                id: schema.feature_flags.id,
                name: schema.feature_flags.name,
                is_active: schema.feature_flags.is_active,
            })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.route_match, key))
            .limit(1);

        await db
            .update(schema.feature_flags)
            .set({ is_active: not(schema.feature_flags.is_active) })
            .where(eq(schema.feature_flags.route_match, key));

        const prevActive = existing[0] ? Boolean(existing[0].is_active) : undefined;
        ctx.setAudit({
            resource: {
                type: 'automation_setting',
                id: existing[0] ? String(existing[0].id) : key,
                label: existing[0]?.name ?? key,
            },
            before: prevActive !== undefined ? { is_active: prevActive } : undefined,
            after: prevActive !== undefined ? { is_active: !prevActive } : undefined,
            metadata: { key },
        });

        revalidatePath('/beheer/services');
        revalidatePath('/beheer/mail');
        return { success: true };
    },
});

export async function toggleAutomationSetting(key: string): Promise<{ success: boolean; error?: string }> {
    return executeToggleAutomationSetting(key);
}
