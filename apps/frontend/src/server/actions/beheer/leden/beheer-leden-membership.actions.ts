'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';

const sendReminderSchema = z.object({
    daysBeforeExpiry: z.number().int().min(1).max(365),
});

const renewMembershipSchema = z.object({
    directusUserId: z.string().min(1),
    months: z.number().int().min(1).max(60),
});

const AZURE_MGMT_URL = process.env.AZURE_MANAGEMENT_SERVICE_URL;
const AZURE_SYNC_URL = process.env.AZURE_SYNC_SERVICE_URL;
const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

const executeSendMembershipReminder = withBeheerAction({
    actionName: 'beheer-leden-membership.sendMembershipReminderAction',
    feature: 'leden',
    schema: sendReminderSchema,
    validationErrorMessage: 'Ongeldig aantal dagen',
    fallbackErrorMessage: 'Interne serverfout bij het versturen van herinneringen.',
    audit: {
        action: 'leden.membership.reminder_sent',
        failureAction: 'leden.membership.reminder_failed',
    },
    handler: async ({ daysBeforeExpiry }, ctx): Promise<{ success: boolean; count?: number; error?: string }> => {
        ctx.setAudit({
            resource: {
                type: 'membership_reminder',
                id: String(daysBeforeExpiry),
                label: `Herinnering (${daysBeforeExpiry} dagen)`,
            },
            metadata: { days_before_expiry: daysBeforeExpiry },
        });

        const siteUrl = process.env.PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL || '';
        const res = await fetch(`${siteUrl}/api/notifications/send-membership-reminder`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ daysBeforeExpiry }),
        });

        if (!res.ok) {
            const errorText = await res.text().catch(() => 'Unknown Error');
            ctx.setAudit({ metadata: { response_error: errorText } });
            return { success: false, error: 'Service onbeschikbaar.' };
        }

        const data = (await res.json()) as { sent?: number };
        const sent = data.sent || 0;
        ctx.setAudit({
            resource: {
                type: 'membership_reminder',
                id: String(daysBeforeExpiry),
                label: `Herinnering (${daysBeforeExpiry} dagen, ${sent} ontvangers)`,
            },
            metadata: { recipient_count: sent },
        });
        return { success: true, count: sent };
    },
});

export async function sendMembershipReminderAction(
    daysBeforeExpiry: number = 30
): Promise<{ success: boolean; count?: number; error?: string }> {
    return executeSendMembershipReminder({ daysBeforeExpiry });
}

const executeRenewMembership = withBeheerAction({
    actionName: 'beheer-leden-membership.renewMembershipAction',
    feature: 'leden',
    schema: renewMembershipSchema,
    validationErrorMessage: 'Ongeldig aantal maanden (1-60)',
    fallbackErrorMessage: 'Er is een fout opgetreden',
    audit: {
        action: 'leden.membership.renewed',
        failureAction: 'leden.membership.renew_failed',
    },
    handler: async ({ directusUserId, months }, ctx): Promise<{ success: boolean; newExpiry?: string; error?: string }> => {
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: directusUserId },
            metadata: { months_added: months },
        });

        const user = await db.query.directus_users.findFirst({
            columns: { email: true, membership_expiry: true, membership_status: true, entra_id: true, first_name: true, last_name: true, phone_number: true, date_of_birth: true },
            where: eq(schema.directus_users.id, directusUserId),
        });
        if (!user) return { success: false, error: 'Kon lid niet ophalen' };

        const today = new Date();
        const currentExpiry = user.membership_expiry ? new Date(user.membership_expiry) : null;
        const baseDate = currentExpiry && currentExpiry > today ? currentExpiry : today;

        const newExpiry = new Date(baseDate);
        newExpiry.setMonth(newExpiry.getMonth() + months);
        const { toLocalISOString } = await import('@/lib/utils/date-utils');
        const newExpiryStr = toLocalISOString(newExpiry) as string;

        const memberLabel = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || directusUserId;
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: memberLabel },
            before: {
                membership_expiry: user.membership_expiry || 'geen',
                membership_status: user.membership_status || 'onbekend',
            },
            after: {
                membership_expiry: newExpiryStr,
                membership_status: 'active',
            },
        });

        await db.update(schema.directus_users).set({
            membership_expiry: newExpiryStr,
            membership_status: 'active',
        }).where(eq(schema.directus_users.id, directusUserId));

        if (user.entra_id && AZURE_MGMT_URL && INTERNAL_TOKEN) {
            await fetch(`${AZURE_MGMT_URL}/api/users/${encodeURIComponent(user.entra_id)}`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${INTERNAL_TOKEN}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ membershipExpiry: newExpiryStr }),
            }).catch((error: unknown) => {
                safeConsoleError(`[beheer-leden-membership.actions.ts][renewMembershipAction] Failed to update Entra ID custom attribute for ${directusUserId}:`, error);
            });

            const firstCommittee = await db.query.committees.findFirst({
                columns: { azure_group_id: true },
                where: eq(schema.committees.name, 'Leden_Actief_Lidmaatschap'),
            });
            const activeGroupId = firstCommittee?.azure_group_id;

            if (activeGroupId) {
                await fetch(`${AZURE_MGMT_URL}/api/groups/${encodeURIComponent(activeGroupId)}/members`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${INTERNAL_TOKEN}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ userId: user.entra_id }),
                }).catch((error: unknown) => {
                    safeConsoleError(`[beheer-leden-membership.actions.ts][renewMembershipAction] Failed to add user to group for ${directusUserId}:`, error);
                });
            }
        }

        if (AZURE_SYNC_URL && INTERNAL_TOKEN) {
            await fetch(`${AZURE_SYNC_URL}/api/sync/run/${encodeURIComponent(directusUserId)}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${INTERNAL_TOKEN}` },
            }).catch((error: unknown) => {
                safeConsoleError(`[beheer-leden-membership.actions.ts][renewMembershipAction] Failed to sync user for ${directusUserId}:`, error);
            });
        }

        const renewSlug = user.email?.split('@')[0]?.replace(/\./g, '-') ?? directusUserId;
        revalidatePath(`/beheer/leden/${encodeURIComponent(renewSlug)}`);
        revalidatePath('/beheer/leden');

        return { success: true, newExpiry: newExpiryStr };
    },
});

export async function renewMembershipAction(
    directusUserId: string,
    months: number = 12
): Promise<{ success: boolean; newExpiry?: string; error?: string }> {
    return executeRenewMembership({ directusUserId, months });
}
