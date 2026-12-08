'use server';

import { revalidatePath } from 'next/cache';
import {
    fetchPreorderByIdDb,
    fetchPreorderWithLinesDb,
    updatePreorderDb,
    restoreStockForLinesDb,
} from '@/server/internal/webshop/webshop-preorder-db.utils';
import { webshopPreorderStatusUpdateSchema } from '@salvemundi/validations/schema/beheer-webshop.zod';
import { withBeheerAction } from '@/server/actions/action-wrapper';

type SimplePreorderResult = { success: boolean; error?: string };
type PreorderPaymentLinkResult = { success: boolean; link?: string; error?: string };

const executeUpdatePreorderStatus = withBeheerAction({
    actionName: 'beheer-webshop-preorders.updatePreorderStatus',
    feature: 'webshop',
    schema: webshopPreorderStatusUpdateSchema,
    validationErrorMessage: 'Ongeldige status.',
    fallbackErrorMessage: 'Bijwerken mislukt.',
    audit: { action: 'webshop.preorder.status_updated' },
    handler: async (data, ctx): Promise<SimplePreorderResult> => {
        const existing = await fetchPreorderByIdDb(data.id);
        const isNewlyCancelled = data.status === 'cancelled' && existing?.status !== 'cancelled';

        const ok = await updatePreorderDb(data.id, { status: data.status });
        if (!ok) throw new Error('Update failed');

        if (isNewlyCancelled) {
            const preorderWithLines = await fetchPreorderWithLinesDb(data.id);
            if (preorderWithLines) await restoreStockForLinesDb(preorderWithLines.lines);
        }

        const preorderLabel =
            `${existing?.first_name ?? ''} ${existing?.last_name ?? ''}`.trim() || `Bestelling #${data.id}`;
        ctx.setAudit({
            resource: { type: 'webshop_preorder', id: String(data.id), label: preorderLabel },
            before: existing ? { status: existing.status } : undefined,
            after: { status: data.status },
        });
        revalidatePath('/beheer/webshop/bestellingen');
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

const executeGetPreorderPaymentLink = withBeheerAction<number, number, PreorderPaymentLinkResult>({
    actionName: 'beheer-webshop-preorders.getPreorderPaymentLink',
    feature: 'webshop',
    fallbackErrorMessage: 'Link ophalen mislukt.',
    audit: false,
    handler: async (id) => {
        const preorder = await fetchPreorderByIdDb(id);
        if (!preorder) return { success: false, error: 'Bestelling niet gevonden.' };

        const publicUrl = process.env.PUBLIC_URL || '';
        const link = `${publicUrl}/merch/bevestiging?preorder=${id}&token=${preorder.access_token}`;

        return { success: true, link };
    },
});

export async function getPreorderPaymentLink(id: number): Promise<PreorderPaymentLinkResult> {
    return executeGetPreorderPaymentLink(id);
}
