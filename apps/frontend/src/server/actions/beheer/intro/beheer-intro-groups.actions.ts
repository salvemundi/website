'use server';

import { z } from 'zod';
import 'server-only';
import { revalidatePath } from 'next/cache';
import {
    introGroupFormSchema,
    type IntroGroup,
    type IntroGroupWithDetails,
} from '@salvemundi/validations/schema/intro.zod';
import {
    getIntroGroupsForBeheerInternal,
    getApprovedOudersInternal,
} from '@/server/queries/intro/beheer-intro.queries';
import { db, schema } from '@salvemundi/db';
import { and, eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';

export async function getIntroGroupsForBeheer(): Promise<IntroGroupWithDetails[]> {
    await requireBeheerFeature('intro');
    return getIntroGroupsForBeheerInternal();
}

export async function getApprovedOudersForPicker(): Promise<
    { user_id: string; first_name: string; last_name: string; email: string }[]
> {
    await requireBeheerFeature('intro');
    return getApprovedOudersInternal();
}

type CreateGroupResult = {
    success: boolean;
    data?: IntroGroup;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

const executeCreateGroup = withBeheerAction<Partial<IntroGroup>, Partial<IntroGroup>, CreateGroupResult>({
    actionName: 'beheer-intro-groups.createGroup',
    feature: 'intro',
    fallbackErrorMessage: 'Aanmaken mislukt.',
    audit: { action: 'intro.group.created' },
    handler: async (data, ctx) => {
        const validated = introGroupFormSchema.safeParse(data);
        if (!validated.success) {
            const fieldErrors = z.flattenError(validated.error).fieldErrors;
            return {
                success: false,
                error: `Validatie mislukt: ${Object.keys(fieldErrors).join(', ')}`,
                fieldErrors,
            };
        }

        const inserted = await db
            .insert(schema.intro_groups)
            .values({
                name: validated.data.name,
                notes: validated.data.notes ?? null,
                user_created: ctx.userId,
            })
            .returning();

        const result = inserted[0];
        ctx.setAudit({
            resource: { type: 'intro_group', id: String(result.id), label: result.name },
            after: { name: result.name, notes: result.notes },
        });

        revalidatePath('/beheer/intro');
        return {
            success: true,
            data: {
                id: result.id,
                name: result.name,
                notes: result.notes,
                user_created: result.user_created,
                created_at: result.created_at,
                updated_at: result.updated_at,
            },
        };
    },
});

export async function createGroup(data: Partial<IntroGroup>): Promise<CreateGroupResult> {
    return executeCreateGroup(data);
}

type UpdateGroupResult = {
    success: boolean;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

const executeUpdateGroup = withBeheerAction<
    { id: number; data: Partial<IntroGroup> },
    { id: number; data: Partial<IntroGroup> },
    UpdateGroupResult
>({
    actionName: 'beheer-intro-groups.updateGroup',
    feature: 'intro',
    fallbackErrorMessage: 'Bijwerken mislukt.',
    audit: { action: 'intro.group.updated' },
    handler: async ({ id, data }, ctx) => {
        const validated = introGroupFormSchema.partial().safeParse(data);
        if (!validated.success) {
            const fieldErrors = z.flattenError(validated.error).fieldErrors;
            return {
                success: false,
                error: `Validatie mislukt: ${Object.keys(fieldErrors).join(', ')}`,
                fieldErrors,
            };
        }

        const existing = await db
            .select({ name: schema.intro_groups.name, notes: schema.intro_groups.notes })
            .from(schema.intro_groups)
            .where(eq(schema.intro_groups.id, id))
            .limit(1);

        await db
            .update(schema.intro_groups)
            .set({ ...validated.data, updated_at: new Date().toISOString() })
            .where(eq(schema.intro_groups.id, id));

        ctx.setAudit({
            resource: {
                type: 'intro_group',
                id: String(id),
                label: validated.data.name ?? existing.at(0)?.name ?? `Groepje #${id}`,
            },
            before: existing.at(0) ? { name: existing[0].name, notes: existing[0].notes } : undefined,
            after: validated.data,
        });

        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function updateGroup(id: number, data: Partial<IntroGroup>): Promise<UpdateGroupResult> {
    return executeUpdateGroup({ id, data });
}

const executeDeleteGroup = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-intro-groups.deleteGroup',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.group.deleted' },
    handler: async (id, ctx) => {
        const existing = await db
            .select({ name: schema.intro_groups.name })
            .from(schema.intro_groups)
            .where(eq(schema.intro_groups.id, id))
            .limit(1);

        await db.delete(schema.intro_groups).where(eq(schema.intro_groups.id, id));

        ctx.setAudit({
            resource: { type: 'intro_group', id: String(id), label: existing[0]?.name ?? `Groepje #${id}` },
        });

        revalidatePath('/beheer/intro');
        revalidatePath('/profiel/intro-attendance');
        return { success: true };
    },
});

export async function deleteGroup(id: number): Promise<{ success: boolean; error?: string }> {
    return executeDeleteGroup(id);
}

const executeAddGroupLeader = withBeheerAction<
    { groupId: number; userId: string },
    { groupId: number; userId: string },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-intro-groups.addGroupLeader',
    feature: 'intro',
    fallbackErrorMessage: 'Toevoegen mislukt.',
    audit: { action: 'intro.group.leader_added' },
    handler: async ({ groupId, userId }, ctx) => {
        const existing = await db
            .select({ intro_group_id: schema.intro_group_leaders.intro_group_id })
            .from(schema.intro_group_leaders)
            .where(eq(schema.intro_group_leaders.user_id, userId))
            .limit(1);

        if (existing.length > 0 && existing[0].intro_group_id !== groupId) {
            return { success: false, error: 'Deze ouder is al gekoppeld aan een ander groepje' };
        }

        await db
            .insert(schema.intro_group_leaders)
            .values({ intro_group_id: groupId, user_id: userId })
            .onConflictDoNothing();

        ctx.setAudit({
            resource: { type: 'intro_group_leader', id: `${groupId}:${userId}`, label: `Groepje #${groupId}` },
            after: { intro_group_id: groupId, user_id: userId },
        });

        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function addGroupLeader(groupId: number, userId: string): Promise<{ success: boolean; error?: string }> {
    return executeAddGroupLeader({ groupId, userId });
}

const executeRemoveGroupLeader = withBeheerAction<
    { groupId: number; userId: string },
    { groupId: number; userId: string },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-intro-groups.removeGroupLeader',
    feature: 'intro',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'intro.group.leader_removed' },
    handler: async ({ groupId, userId }, ctx) => {
        await db
            .delete(schema.intro_group_leaders)
            .where(
                and(
                    eq(schema.intro_group_leaders.intro_group_id, groupId),
                    eq(schema.intro_group_leaders.user_id, userId)
                )
            );

        ctx.setAudit({
            resource: { type: 'intro_group_leader', id: `${groupId}:${userId}`, label: `Groepje #${groupId}` },
            before: { intro_group_id: groupId, user_id: userId },
        });

        revalidatePath('/beheer/intro');
        return { success: true };
    },
});

export async function removeGroupLeader(
    groupId: number,
    userId: string
): Promise<{ success: boolean; error?: string }> {
    return executeRemoveGroupLeader({ groupId, userId });
}
