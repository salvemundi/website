'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';

const AZURE_MGMT_URL = process.env.AZURE_MANAGEMENT_SERVICE_URL;
const AZURE_SYNC_URL = process.env.AZURE_SYNC_SERVICE_URL;
const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

const updateMemberProfileSchema = z.object({
    directusUserId: z.string().min(1),
    payload: z.object({
        first_name: z.string().nullable().optional(),
        last_name: z.string().nullable().optional(),
        phone_number: z.string().nullable().optional(),
        date_of_birth: z.string().nullable().optional(),
    }),
});

const executeUpdateMemberProfile = withBeheerAction({
    actionName: 'beheer-leden-profile.updateMemberProfileAction',
    feature: 'leden',
    schema: updateMemberProfileSchema,
    fallbackErrorMessage: 'Opslaan mislukt',
    audit: {
        action: 'leden.profile.updated',
        failureAction: 'leden.profile.update_failed',
    },
    handler: async ({ directusUserId, payload }, ctx): Promise<{ success: boolean; error?: string }> => {
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: directusUserId },
        });

        const user = await db.query.directus_users.findFirst({
            columns: { email: true, entra_id: true, first_name: true, last_name: true, phone_number: true, date_of_birth: true },
            where: eq(schema.directus_users.id, directusUserId),
        });
        if (!user) return { success: false, error: 'Lid niet gevonden' };

        const memberLabel = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || directusUserId;
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: memberLabel },
            before: {
                first_name: user.first_name,
                last_name: user.last_name,
                phone_number: user.phone_number,
                date_of_birth: user.date_of_birth,
            },
            after: payload,
        });

        if (user.entra_id && AZURE_MGMT_URL && INTERNAL_TOKEN) {
            await fetch(`${AZURE_MGMT_URL}/api/users/${encodeURIComponent(user.entra_id)}`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${INTERNAL_TOKEN}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    displayName: payload.first_name || payload.last_name ? `${payload.first_name || ''} ${payload.last_name || ''}`.trim() : undefined,
                    phoneNumber: payload.phone_number,
                    dateOfBirth: payload.date_of_birth,
                }),
            }).catch((error: unknown) => {
                safeConsoleError(`[beheer-leden-profile.actions.ts][updateMemberProfileAction] Azure patch request failed:`, error);
            });
        }

        if (AZURE_SYNC_URL && INTERNAL_TOKEN) {
            await fetch(`${AZURE_SYNC_URL}/api/sync/run/${encodeURIComponent(directusUserId)}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${INTERNAL_TOKEN}` },
            }).catch((error: unknown) => {
                safeConsoleError(`[beheer-leden-profile.actions.ts][updateMemberProfileAction] Failed to sync user for ${directusUserId}:`, error);
            });
        }

        const emailSlugForUpdate = user.email?.split('@')[0]?.replace(/\./g, '-') ?? directusUserId;
        revalidatePath(`/beheer/leden/${encodeURIComponent(emailSlugForUpdate)}`);
        return { success: true };
    },
});

export async function updateMemberProfileAction(
    directusUserId: string,
    payload: {
        first_name?: string | null;
        last_name?: string | null;
        phone_number?: string | null;
        date_of_birth?: string | null;
    }
): Promise<{ success: boolean; error?: string }> {
    return executeUpdateMemberProfile({ directusUserId, payload });
}
