'use server';

import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
    assignTripGroupSchema,
    createTripGroupSchema,
    updateTripGroupSchema,
    type AssignTripGroupInput,
    type CreateTripGroupInput,
    type TripGroup,
    type UpdateTripGroupInput,
} from '@salvemundi/validations/schema/beheer-trip.zod';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import {
    assignSignupToGroup,
    createTripGroupDb,
    deleteTripGroupDb,
    fetchTripGroupByIdDb,
    fetchTripGroupsDb,
    updateTripGroupDb,
} from '@/server/internal/reis/reis-group-db.utils';
import { fetchTripSignupByIdDb } from '@/server/internal/reis/reis-signup-db.utils';

export async function getTripGroupsAction(tripId: number): Promise<TripGroup[]> {
    await requireBeheerFeature('reis');
    return fetchTripGroupsDb(tripId);
}

type GroupMutationResult =
    | { success: true; group: TripGroup }
    | { success: false; error: string; fieldErrors?: ActionFieldErrors };

const executeCreateTripGroup = withBeheerAction<
    CreateTripGroupInput,
    CreateTripGroupInput,
    GroupMutationResult
>({
    actionName: 'beheer-reis-groups.createTripGroup',
    feature: 'reis',
    fallbackErrorMessage: 'Aanmaken van groep mislukt.',
    audit: { action: 'reis.group.created' },
    handler: async (input, ctx) => {
        const validated = createTripGroupSchema.safeParse(input);
        if (!validated.success) {
            return {
                success: false,
                error: 'Vul alle velden correct in.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
            };
        }

        const created = await createTripGroupDb(validated.data);

        ctx.setAudit({
            resource: {
                type: 'trip_group',
                id: String(created.id),
                label: created.name,
            },
            after: {
                trip_id: created.trip_id,
                type: created.type,
                name: created.name,
                capacity: created.capacity,
                notes: created.notes,
                is_locked: created.is_locked,
                display_order: created.display_order,
            },
            metadata: { trip_id: created.trip_id, group_type: created.type },
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');

        return { success: true, group: created };
    },
});

export async function createTripGroupAction(input: CreateTripGroupInput): Promise<GroupMutationResult> {
    return executeCreateTripGroup(input);
}

const executeUpdateTripGroup = withBeheerAction<
    UpdateTripGroupInput,
    UpdateTripGroupInput,
    GroupMutationResult
>({
    actionName: 'beheer-reis-groups.updateTripGroup',
    feature: 'reis',
    fallbackErrorMessage: 'Bijwerken van groep mislukt.',
    audit: { action: 'reis.group.updated' },
    handler: async (input, ctx) => {
        const validated = updateTripGroupSchema.safeParse(input);
        if (!validated.success) {
            return {
                success: false,
                error: 'Vul alle velden correct in.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
            };
        }

        const existing = await fetchTripGroupByIdDb(validated.data.id);
        if (!existing) {
            return { success: false, error: 'Groep niet gevonden.' };
        }

        const updated = await updateTripGroupDb(validated.data);
        if (!updated) {
            return { success: false, error: 'Bijwerken van groep mislukt.' };
        }

        ctx.setAudit({
            resource: {
                type: 'trip_group',
                id: String(updated.id),
                label: updated.name,
            },
            before: {
                name: existing.name,
                capacity: existing.capacity,
                notes: existing.notes,
                is_locked: existing.is_locked,
                display_order: existing.display_order,
            },
            after: {
                name: updated.name,
                capacity: updated.capacity,
                notes: updated.notes,
                is_locked: updated.is_locked,
                display_order: updated.display_order,
            },
            metadata: { trip_id: updated.trip_id, group_type: updated.type },
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');

        return { success: true, group: updated };
    },
});

export async function updateTripGroupAction(input: UpdateTripGroupInput): Promise<GroupMutationResult> {
    return executeUpdateTripGroup(input);
}

const executeDeleteTripGroup = withBeheerAction<
    number,
    number,
    { success: true } | { success: false; error: string }
>({
    actionName: 'beheer-reis-groups.deleteTripGroup',
    feature: 'reis',
    fallbackErrorMessage: 'Verwijderen van groep mislukt.',
    audit: { action: 'reis.group.deleted' },
    handler: async (groupId, ctx) => {
        const existing = await fetchTripGroupByIdDb(groupId);
        if (!existing) {
            return { success: false, error: 'Groep niet gevonden.' };
        }

        const deleted = await deleteTripGroupDb(groupId);
        if (!deleted) {
            return { success: false, error: 'Verwijderen van groep mislukt.' };
        }

        ctx.setAudit({
            resource: {
                type: 'trip_group',
                id: String(groupId),
                label: existing.name,
            },
            before: {
                trip_id: existing.trip_id,
                type: existing.type,
                name: existing.name,
                capacity: existing.capacity,
                is_locked: existing.is_locked,
            },
            metadata: { trip_id: existing.trip_id, group_type: existing.type },
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');

        return { success: true };
    },
});

export async function deleteTripGroupAction(
    groupId: number
): Promise<{ success: true } | { success: false; error: string }> {
    return executeDeleteTripGroup(groupId);
}

export type AssignBeheerGroupResult =
    | {
          success: true;
          overCapacityWarning: boolean;
          occupiedAfter: number | null;
          capacity: number | null;
      }
    | { success: false; error: string };

const executeAssignTripGroup = withBeheerAction<
    AssignTripGroupInput,
    AssignTripGroupInput,
    AssignBeheerGroupResult
>({
    actionName: 'beheer-reis-groups.assignTripGroup',
    feature: 'reis',
    fallbackErrorMessage: 'Toewijzen mislukt.',
    audit: { action: 'reis.group.assigned' },
    handler: async (input, ctx) => {
        const validated = assignTripGroupSchema.safeParse(input);
        if (!validated.success) {
            return { success: false, error: 'Ongeldige toewijzing.' };
        }

        const { tripId, signupId, type, groupId } = validated.data;
        const result = await assignSignupToGroup({
            tripId,
            signupId,
            type,
            groupId,
            mode: 'beheer',
        });

        if (!result.success) {
            return { success: false, error: result.error };
        }

        const signup = await fetchTripSignupByIdDb(signupId).catch(() => null);
        const signupLabel = signup
            ? `${signup.first_name || ''} ${signup.last_name || ''}`.trim() || `Aanmelding #${signupId}`
            : `Aanmelding #${signupId}`;

        ctx.setAudit({
            resource: {
                type: 'trip_signup',
                id: String(signupId),
                label: signupLabel,
            },
            before: { [type === 'room' ? 'room_id' : 'bus_id']: result.previousGroupId },
            after: { [type === 'room' ? 'room_id' : 'bus_id']: result.newGroupId },
            metadata: {
                trip_id: tripId,
                group_type: type,
                over_capacity_warning: result.overCapacityWarning,
            },
        });

        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');
        revalidatePath(`/beheer/reis/deelnemer/${signupId}`);

        return {
            success: true,
            overCapacityWarning: result.overCapacityWarning,
            occupiedAfter: result.occupiedAfter,
            capacity: result.capacity,
        };
    },
});

export async function assignTripGroupAction(
    input: AssignTripGroupInput
): Promise<AssignBeheerGroupResult> {
    return executeAssignTripGroup(input);
}
