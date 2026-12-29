'use server';

import { revalidatePath } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq, and } from 'drizzle-orm';
import type { CommitteeMember } from '@/server/queries/commissies/beheer-commissies.queries';
import { getCommitteeMembers as getCommitteeMembersQuery } from '@/server/queries/commissies/beheer-commissies.queries';
import { revalidatePublicCommitteesCache } from '@/server/queries/commissies/public-committees.cache';
import {
    updateCommitteeDetailsSchema,
    addCommitteeMemberSchema,
    toggleCommitteeLeaderSchema,
    removeCommitteeMemberSchema,
} from '@salvemundi/validations';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { revalidateUserCache } from '@/server/queries/beheer/feature-flags.queries';
import { invalidateUserSessionsCache } from '@/server/auth/session-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/shared/lib/logger';
import {
    isLastAzureGroupOwnerError,
    LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE,
} from '@/server/actions/beheer/leden/beheer-leden-azure.helpers';

interface AzureErrorResponse {
    details?: string;
}

const getAzureManagementUrl = (): string | undefined => process.env.AZURE_MANAGEMENT_SERVICE_URL;

const serviceHeaders = (contentType = true): Record<string, string> => {
    const token = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    if (!token) throw new Error('INTERNAL_SERVICE_TOKEN is missing');
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (contentType) headers['Content-Type'] = 'application/json';
    return headers;
};

function formatMemberLabel(
    user: { first_name?: string | null; last_name?: string | null; email?: string | null } | null | undefined,
    fallback: string
): string {
    return `${user?.first_name ?? ''} ${user?.last_name ?? ''}`.trim() || user?.email || fallback;
}

function triggerUserSync(entraId: string, context: string): void {
    const syncUrl = process.env.AZURE_SYNC_SERVICE_URL;
    const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    if (!syncUrl || !internalToken) return;

    fetch(`${syncUrl}/api/sync/run/${encodeURIComponent(entraId)}`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${internalToken}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: ['status'], convertUpn: true }),
    }).catch((syncErr: unknown) => {
        safeConsoleError(`[beheer-committees.actions.ts][${context}] Failed to trigger sync for user ${entraId}:`, syncErr);
    });
}

export async function getCommitteeMembers(committeeId: string): Promise<CommitteeMember[]> {
    await requireBeheerFeature('commissies');
    return getCommitteeMembersQuery(committeeId);
}

const executeUpdateCommitteeDetails = withBeheerAction({
    actionName: 'beheer-committees.updateCommitteeDetails',
    feature: 'commissies',
    schema: updateCommitteeDetailsSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Opslaan mislukt',
    audit: {
        action: 'commissies.committee.updated',
        failureAction: 'commissies.committee.update_failed',
    },
    handler: async ({ committeeId, payload }, ctx): Promise<{ success: boolean; error?: string }> => {
        const existing = await db.query.committees.findFirst({
            where: eq(schema.committees.id, Number(committeeId)),
            columns: { name: true, short_description: true, description: true, image: true },
        });
        ctx.setAudit({
            resource: { type: 'committee', id: committeeId, label: existing?.name || `Commissie #${committeeId}` },
            before: {
                short_description: existing?.short_description ?? null,
                description: existing?.description ?? null,
                image: existing?.image ?? null,
            },
            after: payload,
        });

        await db.update(schema.committees)
            .set(payload)
            .where(eq(schema.committees.id, Number(committeeId)));
        revalidatePath(`/beheer/commissies/${committeeId}`);
        revalidatePath('/beheer/commissies');
        revalidatePublicCommitteesCache();
        return { success: true };
    },
});

export async function updateCommitteeDetails(
    committeeId: string,
    payload: { short_description?: string; description?: string; image?: string }
): Promise<{ success: boolean; error?: string }> {
    return executeUpdateCommitteeDetails({ committeeId, payload });
}

const executeAddCommitteeMember = withBeheerAction({
    actionName: 'beheer-committees.addCommitteeMember',
    feature: 'commissies',
    schema: addCommitteeMemberSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Toevoegen van commissielid mislukt.',
    audit: {
        action: 'commissies.member.added',
        failureAction: 'commissies.member.add_failed',
    },
    handler: async ({ azureGroupId, committeeId, userEmail }, ctx): Promise<{ success: boolean; error?: string }> => {
        const [user, committee] = await Promise.all([
            db.query.directus_users.findFirst({
                where: eq(schema.directus_users.email, userEmail),
                columns: { id: true, entra_id: true, first_name: true, last_name: true, email: true },
            }),
            db.query.committees.findFirst({
                where: eq(schema.committees.id, Number(committeeId)),
                columns: { id: true, name: true },
            }),
        ]);

        if (!user || !user.entra_id) {
            return { success: false, error: 'Gebruiker niet gevonden in het systeem (email onbekend of niet gesynchroniseerd)' };
        }

        const committeeLabel = committee?.name || `Commissie #${committeeId}`;
        ctx.setAudit({
            resource: {
                type: 'committee_member',
                id: `${committeeId}:${user.id}`,
                label: `${formatMemberLabel(user, userEmail)} (${committeeLabel})`,
            },
            before: { in_committee: false },
            after: { in_committee: true, is_leader: false },
            metadata: {
                committee_id: Number(committeeId),
                committee_name: committeeLabel,
                user_id: user.id,
                azure_group_id: azureGroupId,
            },
        });

        const azureResponse = await fetch(`${getAzureManagementUrl()}/api/groups/${encodeURIComponent(azureGroupId)}/members`, {
            method: 'POST',
            headers: serviceHeaders(),
            body: JSON.stringify({ userId: user.entra_id }),
        });
        if (!azureResponse.ok) {
            const azureError = await azureResponse.json().catch(() => ({})) as AzureErrorResponse;
            safeConsoleError(`[beheer-committees.actions.ts][addCommitteeMember] Failed to add committee member ${userEmail}:`, azureError);
            ctx.setAudit({ metadata: { azure_details: azureError.details ?? `Azure HTTP ${azureResponse.status}` } });
            return { success: false, error: 'Bewerking in Azure mislukt. Probeer het later opnieuw.' };
        }

        try {
            await db.insert(schema.committee_members).values({
                user_id: user.id,
                committee_id: Number(committeeId),
                is_leader: false,
                is_visible: true,
            });
            await revalidateUserCache();
            await invalidateUserSessionsCache(user.id);
            revalidatePath('/beheer/commissies');
            revalidatePublicCommitteesCache();
            triggerUserSync(user.entra_id, 'addCommitteeMember');
        } catch (error: unknown) {
            safeConsoleError(`[beheer-committees.actions.ts][addCommitteeMember] Failed to write local membership to Directus:`, error);
            await ctx.reportFailure(error, { stage: 'local_db_insert' });
        }

        return { success: true };
    },
});

export async function addCommitteeMember(
    azureGroupId: string,
    committeeId: string,
    userEmail: string
): Promise<{ success: boolean; error?: string }> {
    return executeAddCommitteeMember({ azureGroupId, committeeId, userEmail });
}

const executeRemoveCommitteeMember = withBeheerAction({
    actionName: 'beheer-committees.removeCommitteeMember',
    feature: 'commissies',
    schema: removeCommitteeMemberSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Verwijderen van commissielid mislukt.',
    audit: {
        action: 'commissies.member.removed',
        failureAction: 'commissies.member.remove_failed',
    },
    handler: async ({ azureGroupId, entraId, isLeader }, ctx): Promise<{ success: boolean; error?: string }> => {
        const [user, committee] = await Promise.all([
            db.query.directus_users.findFirst({
                where: eq(schema.directus_users.entra_id, entraId),
                columns: { id: true, first_name: true, last_name: true, email: true },
            }),
            db.query.committees.findFirst({
                where: eq(schema.committees.azure_group_id, azureGroupId),
                columns: { id: true, name: true },
            }),
        ]);

        const committeeLabel = committee?.name || azureGroupId;
        ctx.setAudit({
            resource: {
                type: 'committee_member',
                id: `${committee?.id ?? azureGroupId}:${user?.id ?? entraId}`,
                label: `${formatMemberLabel(user, entraId)} (${committeeLabel})`,
            },
            before: { in_committee: true, is_leader: Boolean(isLeader) },
            after: { in_committee: false, is_leader: false },
            metadata: {
                committee_id: committee?.id ?? null,
                committee_name: committeeLabel,
                user_id: user?.id ?? null,
                entra_id: entraId,
                azure_group_id: azureGroupId,
                was_leader: Boolean(isLeader),
            },
        });

        try {
            const ownerRes = await fetch(`${getAzureManagementUrl()}/api/groups/${encodeURIComponent(azureGroupId)}/owners/${encodeURIComponent(entraId)}`, {
                method: 'DELETE',
                headers: serviceHeaders(false),
            });
            if (!ownerRes.ok) {
                const body = await ownerRes.json().catch(() => ({})) as AzureErrorResponse;
                safeConsoleError(`[beheer-committees.actions.ts][removeCommitteeMember] Failed to remove owner ${entraId} from ${azureGroupId}:`, body);
                if (isLastAzureGroupOwnerError(body.details ?? '')) {
                    ctx.setAudit({ metadata: { azure_details: body.details ?? `Azure HTTP ${ownerRes.status}` } });
                    return { success: false, error: LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE };
                }
            }
        } catch (error: unknown) {
            safeConsoleError(`[beheer-committees.actions.ts][removeCommitteeMember] Fetch error removing owner ${entraId}:`, error);
        }

        const azureResponse = await fetch(`${getAzureManagementUrl()}/api/groups/${encodeURIComponent(azureGroupId)}/members/${encodeURIComponent(entraId)}`, {
            method: 'DELETE',
            headers: serviceHeaders(false),
        });
        if (!azureResponse.ok) {
            const memberError = await azureResponse.json().catch(() => ({})) as AzureErrorResponse;
            safeConsoleError(`[beheer-committees.actions.ts][removeCommitteeMember] Failed to remove member ${entraId} from ${azureGroupId}:`, memberError);
            ctx.setAudit({ metadata: { azure_details: memberError.details ?? `Azure HTTP ${azureResponse.status}` } });
            return { success: false, error: 'Verwijderen uit Azure groep mislukt.' };
        }

        try {
            if (user && committee) {
                await db.delete(schema.committee_members).where(
                    and(
                        eq(schema.committee_members.user_id, user.id),
                        eq(schema.committee_members.committee_id, committee.id)
                    )
                );
                await revalidateUserCache();
                await invalidateUserSessionsCache(user.id);
            }
            revalidatePath('/beheer/commissies');
            revalidatePublicCommitteesCache();
        } catch (error: unknown) {
            safeConsoleError(`[beheer-committees.actions.ts][removeCommitteeMember] Failed to delete local membership from Directus:`, error);
            await ctx.reportFailure(error, { stage: 'local_db_delete' });
        }

        return { success: true };
    },
});

export async function removeCommitteeMember(
    azureGroupId: string,
    entraId: string,
    isLeader?: boolean
): Promise<{ success: boolean; error?: string }> {
    return executeRemoveCommitteeMember({ azureGroupId, entraId, isLeader });
}

const executeToggleCommitteeLeader = withBeheerAction({
    actionName: 'beheer-committees.toggleCommitteeLeader',
    feature: 'commissies',
    schema: toggleCommitteeLeaderSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: {
        action: 'commissies.leader.updated',
        failureAction: 'commissies.leader.update_failed',
    },
    handler: async ({ membershipId, currentIsLeader, azureGroupId, entraId }, ctx): Promise<{ success: boolean; error?: string }> => {
        const membership = await db.query.committee_members.findFirst({
            where: eq(schema.committee_members.id, membershipId),
            columns: { user_id: true, committee_id: true },
        });
        const [memberUser, committee] = await Promise.all([
            membership?.user_id
                ? db.query.directus_users.findFirst({
                      where: eq(schema.directus_users.id, membership.user_id),
                      columns: { id: true, first_name: true, last_name: true, email: true },
                  })
                : Promise.resolve(undefined),
            membership?.committee_id
                ? db.query.committees.findFirst({
                      where: eq(schema.committees.id, membership.committee_id),
                      columns: { id: true, name: true },
                  })
                : Promise.resolve(undefined),
        ]);

        const nextIsLeader = !currentIsLeader;
        const committeeLabel = committee?.name || (membership?.committee_id ? `Commissie #${membership.committee_id}` : 'Onbekende commissie');
        ctx.setAudit({
            resource: {
                type: 'committee_member',
                id: String(membershipId),
                label: `${formatMemberLabel(memberUser, entraId)} (${committeeLabel})`,
            },
            before: { is_leader: currentIsLeader },
            after: { is_leader: nextIsLeader },
            metadata: {
                membership_id: membershipId,
                committee_id: membership?.committee_id ?? null,
                committee_name: committeeLabel,
                user_id: membership?.user_id ?? null,
                entra_id: entraId,
                azure_group_id: azureGroupId ?? null,
            },
        });

        await db.update(schema.committee_members)
            .set({ is_leader: nextIsLeader })
            .where(eq(schema.committee_members.id, membershipId));
        await revalidateUserCache();
        if (membership?.user_id) {
            await invalidateUserSessionsCache(membership.user_id);
        }
        revalidatePath('/beheer/commissies');
        revalidatePublicCommitteesCache();

        if (azureGroupId) {
            const path = currentIsLeader
                ? `${getAzureManagementUrl()}/api/groups/${encodeURIComponent(azureGroupId)}/owners/${encodeURIComponent(entraId)}`
                : `${getAzureManagementUrl()}/api/groups/${encodeURIComponent(azureGroupId)}/owners`;
            const method = currentIsLeader ? 'DELETE' : 'POST';
            try {
                const response = await fetch(path, {
                    method,
                    headers: serviceHeaders(method === 'POST'),
                    body: currentIsLeader ? undefined : JSON.stringify({ userId: entraId }),
                });
                if (!response.ok) {
                    const body = await response.json().catch(() => ({})) as AzureErrorResponse;
                    const errMsg = body.details || `Azure HTTP ${response.status}`;
                    safeConsoleError(`[beheer-committees.actions.ts][toggleCommitteeLeader] Failed to toggle leader in Azure for ${entraId}:`, body);
                    if (currentIsLeader && isLastAzureGroupOwnerError(errMsg)) {
                        await db.update(schema.committee_members)
                            .set({ is_leader: true })
                            .where(eq(schema.committee_members.id, membershipId));
                        ctx.setAudit({ metadata: { azure_details: errMsg } });
                        return { success: false, error: LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE };
                    }
                    await ctx.reportFailure(errMsg, { stage: 'azure_owner_sync' });
                }
            } catch (error: unknown) {
                safeConsoleError(`[beheer-committees.actions.ts][toggleCommitteeLeader] Failed to toggle leader in Azure for ${entraId}:`, error);
                await ctx.reportFailure(error, { stage: 'azure_owner_sync' });
            }
        }

        return { success: true };
    },
});

export async function toggleCommitteeLeader(
    membershipId: number,
    currentIsLeader: boolean,
    azureGroupId: string | null | undefined,
    entraId: string
): Promise<{ success: boolean; error?: string }> {
    return executeToggleCommitteeLeader({ membershipId, currentIsLeader, azureGroupId, entraId });
}
