'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@salvemundi/db';
import {
    cancelWebshopPreorderAndRestoreStock,
    validateWebshopStatusTransition,
} from '@salvemundi/db/webshop-stock';
import {
    fetchPreorderByIdDb,
    updatePreorderDb,
} from '@/server/internal/webshop/webshop-preorder-db.utils';
import { webshopPreorderStatusUpdateSchema } from '@salvemundi/validations/schema/beheer-webshop.zod';
import { withBeheerAction } from '@/server/actions/action-wrapper';

type SimplePreorderResult = { success: boolean; error?: string };

const executeUpdatePreorderStatus = withBeheerAction({
    actionName: 'beheer-webshop-preorders.updatePreorderStatus',
    feature: 'webshop',
    schema: webshopPreorderStatusUpdateSchema,
    validationErrorMessage: 'Ongeldige status.',
    fallbackErrorMessage: 'Bijwerken mislukt.',
    audit: { action: 'webshop.preorder.status_updated' },
    handler: async (data, ctx): Promise<SimplePreorderResult> => {
        const existing = await fetchPreorderByIdDb(data.id);
        if (!existing) {
            return { success: false, error: 'Bestelling niet gevonden.' };
        }

        const transition = validateWebshopStatusTransition(existing.status, data.status);
        if (!transition.allowed) {
            return {
                success: false,
                error: transition.error,
            };
        }

        if (data.status === 'cancelled') {
            await cancelWebshopPreorderAndRestoreStock(db, data.id);
        } else {
            const ok = await updatePreorderDb(data.id, { status: data.status });
            if (!ok) throw new Error('Update failed');
        }

        const preorderLabel =
            `${existing.first_name} ${existing.last_name}`.trim() || `Bestelling #${data.id}`;
        ctx.setAudit({
            resource: { type: 'webshop_preorder', id: String(data.id), label: preorderLabel },
            before: { status: existing.status },
            after: { status: data.status },
        });
        revalidatePath('/beheer/webshop');
        revalidatePath('/beheer/webshop/bestellingen');
        revalidatePath('/beheer/webshop/afhalen');
        return { success: true };
    },
});

export async function updatePreorderStatus(id: number, status: string): Promise<SimplePreorderResult> {
    return executeUpdatePreorderStatus({ id, status });
}

const executeToggleOrderPickedUp = withBeheerAction<
    { id: number; pickedUp: boolean },
    { id: number; pickedUp: boolean },
    SimplePreorderResult
>({
    actionName: 'beheer-webshop-preorders.toggleOrderPickedUp',
    feature: 'webshop_pickup',
    fallbackErrorMessage: 'Bijwerken mislukt.',
    audit: { action: 'webshop.order.picked_up_toggled' },
    handler: async ({ id, pickedUp }, ctx) => {
        const existing = await fetchPreorderByIdDb(id);
        const ok = await updatePreorderDb(id, {
            picked_up: pickedUp,
            picked_up_at: pickedUp ? new Date().toISOString() : null,
        });
        if (!ok) throw new Error('Update failed');

        const preorderLabel =
            `${existing?.first_name ?? ''} ${existing?.last_name ?? ''}`.trim() || `Bestelling #${id}`;
        ctx.setAudit({
            resource: { type: 'webshop_preorder', id: String(id), label: preorderLabel },
            before: { picked_up: existing?.picked_up ?? !pickedUp },
            after: { picked_up: pickedUp },
        });
        revalidatePath('/beheer/webshop/afhalen');
        return { success: true };
    },
});

export async function toggleOrderPickedUp(id: number, pickedUp: boolean): Promise<SimplePreorderResult> {
    return executeToggleOrderPickedUp({ id, pickedUp });
}
