'use server';

import { revalidateTag, revalidatePath } from 'next/cache';
import { invalidateUserSessionsCache } from '@/server/auth/session-utils';
import { z } from 'zod';
import { db, schema } from '@salvemundi/db';
import { and, eq } from 'drizzle-orm';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { revalidatePublicCommitteesCache } from '@/server/queries/commissies/public-committees.cache';
import { safeConsoleError } from '@/shared/lib/logger';
import { fetchInternalService } from '@/server/utils/internal-service';
import { requestAzureGroupMembershipChange } from './beheer-leden-azure.helpers';

const AZURE_MGMT_URL = process.env.AZURE_MANAGEMENT_SERVICE_URL;
const INTERNAL_TOKEN = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

const manageAzureMembershipSchema = z.object({
    userId: z.string().min(1),
    azureGroupId: z.string().min(1),
    action: z.enum(['add', 'remove']),
    directusUserId: z.string().min(1),
});

const provisionAzureAccountSchema = z.object({
    directusUserId: z.string().min(1),
});

const executeManageAzureMembership = withBeheerAction({
    actionName: 'beheer-leden-azure.manageAzureMembershipAction',
    feature: 'leden',
    schema: manageAzureMembershipSchema,
    validationErrorMessage: 'Dit comité is niet gekoppeld aan Azure.',
    fallbackErrorMessage: 'Er is een fout opgetreden bij het bijwerken in Azure.',
    audit: {
        action: 'leden.azure_membership.updated',
        failureAction: 'leden.azure_membership.failed',
    },
    handler: async ({ userId, azureGroupId, action, directusUserId }, ctx): Promise<{ success: boolean; error?: string }> => {
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: directusUserId },
            metadata: { azure_group_id: azureGroupId, action },
        });

        const mgmtResult = await requestAzureGroupMembershipChange({
            azureGroupId,
            userId,
            action,
            fetchService: (path, init) =>
                fetchInternalService('Azure Management Service', process.env.AZURE_MANAGEMENT_SERVICE_URL, path, init),
            onHttpError: ({ status, action: failedAction, reason }) => {
                safeConsoleError(
                    `[beheer-leden-azure.actions.ts][manageAzureMembershipAction] Azure Management HTTP ${status} during ${failedAction}: ${reason}`
                );
            },
        });

        if (!mgmtResult.ok) {
            ctx.setAudit({ metadata: { response_error: mgmtResult.responseError } });
            return { success: false, error: mgmtResult.error };
        }

        const committee = await db.query.committees.findFirst({
            columns: { id: true },
            where: eq(schema.committees.azure_group_id, azureGroupId),
        });
        if (committee) {
            if (action === 'remove') {
                await db.delete(schema.committee_members).where(
                    and(
                        eq(schema.committee_members.user_id, directusUserId),
                        eq(schema.committee_members.committee_id, committee.id)
                    )
                );
            } else {
                const existing = await db.query.committee_members.findFirst({
                    columns: { id: true },
                    where: and(
                        eq(schema.committee_members.user_id, directusUserId),
                        eq(schema.committee_members.committee_id, committee.id)
                    ),
                });
                if (!existing) {
                    await db.insert(schema.committee_members).values({
                        user_id: directusUserId,
                        committee_id: committee.id,
                        is_leader: false,
                        is_visible: true,
                    });
                }
            }
        }

        const firstRevalRow = await db.query.directus_users.findFirst({
            columns: { email: true, first_name: true, last_name: true },
            where: eq(schema.directus_users.id, directusUserId),
        });
        const emailSlug = firstRevalRow?.email?.split('@')[0]?.replace(/\./g, '-') ?? directusUserId;
        revalidatePath(`/beheer/leden/${encodeURIComponent(emailSlug)}`);
        revalidatePath('/beheer/commissies');
        revalidateTag(`user_${directusUserId}`, 'max');
        revalidateTag(`user_committees_${directusUserId}`, 'max');
        revalidatePublicCommitteesCache();
        await invalidateUserSessionsCache(directusUserId);

        const memberLabel = `${firstRevalRow?.first_name ?? ''} ${firstRevalRow?.last_name ?? ''}`.trim() || directusUserId;
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: memberLabel },
            before: { in_group: action === 'remove', azure_group_id: azureGroupId },
            after: { in_group: action === 'add', azure_group_id: azureGroupId },
        });

        return { success: true };
    },
});

export async function manageAzureMembershipAction(
    userId: string,
    azureGroupId: string,
    action: 'add' | 'remove',
    directusUserId: string
): Promise<{ success: boolean; error?: string }> {
    return executeManageAzureMembership({ userId, azureGroupId, action, directusUserId });
}

const executeProvisionAzureAccount = withBeheerAction({
    actionName: 'beheer-leden-azure.provisionAzureAccountAction',
    feature: 'leden',
    schema: provisionAzureAccountSchema,
    fallbackErrorMessage: 'Er is een fout opgetreden bij het aanmaken van het Azure account.',
    audit: {
        action: 'leden.azure_membership.provisioned',
        failureAction: 'leden.azure_membership.provision_failed',
    },
    handler: async ({ directusUserId }, ctx): Promise<{ success: boolean; error?: string }> => {
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: directusUserId },
        });

        const user = await db.query.directus_users.findFirst({
            columns: { email: true, first_name: true, last_name: true, phone_number: true, date_of_birth: true },
            where: eq(schema.directus_users.id, directusUserId),
        });
        if (!user || !user.email) return { success: false, error: 'Lid niet gevonden of geen e-mailadres.' };

        const memberLabel = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || directusUserId;
        ctx.setAudit({
            resource: { type: 'member', id: directusUserId, label: memberLabel },
            after: { entra_provisioned: true },
            metadata: { email: user.email },
        });

        const res = await fetch(`${AZURE_MGMT_URL}/api/provisioning/user`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${INTERNAL_TOKEN}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                email: user.email,
                firstName: user.first_name,
                lastName: user.last_name,
                phoneNumber: user.phone_number,
                dateOfBirth: user.date_of_birth,
            }),
        });

        if (!res.ok) {
            const errorData = (await res.json().catch(() => ({ error: 'Onbekende fout' }))) as { error?: string };
            safeConsoleError(`[beheer-leden-azure.actions.ts][provisionAzureAccountAction] Failed to provision Azure account for ${directusUserId}:`, errorData);
            return { success: false, error: errorData.error || 'Azure provisioning mislukt.' };
        }

        const provisionSlug = user.email.split('@')[0].replace(/\./g, '-');
        revalidatePath(`/beheer/leden/${encodeURIComponent(provisionSlug)}`);
        return { success: true };
    },
});

export async function provisionAzureAccountAction(
    directusUserId: string
): Promise<{ success: boolean; error?: string }> {
    return executeProvisionAzureAccount({ directusUserId });
}
