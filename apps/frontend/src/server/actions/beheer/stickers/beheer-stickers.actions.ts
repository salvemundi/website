'use server';

import { revalidateTag, revalidatePath } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';

type StickerRow = typeof schema.Stickers.$inferSelect;
type DeleteStickerResult = { success: boolean; error?: string };
type UpdateStickerResult = { success: boolean; data?: StickerRow; error?: string };

export async function getStickers() {
    await requireBeheerFeature('stickers');

    try {
        const rows = await db.query.Stickers.findMany({
            with: {
                directus_user_user_created: {
                    columns: {
                        id: true,
                        first_name: true,
                        last_name: true,
                        avatar: true,
                        email: true,
                    },
                },
            },
            orderBy: (stickers, { desc }) => [desc(stickers.date_created)],
        });

        return rows.map((s) => ({
            id: Number(s.id),
            latitude: Number(s.latitude),
            longitude: Number(s.longitude),
            location_name: s.location_name || '',
            status: s.status || 'draft',
            description: s.description || null,
            image: s.image || null,
            city: s.city || null,
            country: s.country || null,
            address: s.address || null,
            date_created: s.date_created ? String(s.date_created) : null,
            user_created: s.directus_user_user_created
                ? {
                    id: s.directus_user_user_created.id,
                    first_name: s.directus_user_user_created.first_name,
                    last_name: s.directus_user_user_created.last_name,
                    avatar: s.directus_user_user_created.avatar,
                    email: s.directus_user_user_created.email,
                }
                : null,
        }));
    } catch (error: unknown) {
        safeConsoleError('[beheer-stickers.actions.ts][getStickers] Failed to fetch stickers:', error);
        throw new Error('Could not fetch stickers');
    }
}

const executeDeleteSticker = withBeheerAction<number, number, DeleteStickerResult>({
    actionName: 'beheer-stickers.deleteSticker',
    feature: 'stickers',
    fallbackErrorMessage: 'Fout bij verwijderen van sticker.',
    audit: { action: 'systeem.sticker.deleted' },
    handler: async (id, ctx) => {
        const existingRows = await db.select().from(schema.Stickers).where(eq(schema.Stickers.id, id)).limit(1);
        const existing = existingRows.at(0);

        await db.delete(schema.Stickers).where(eq(schema.Stickers.id, id));
        revalidatePath('/beheer/stickers');
        revalidatePath('/stickers');
        revalidateTag('stickers', 'max');

        ctx.setAudit({
            resource: {
                type: 'sticker',
                id: String(id),
                label: existing?.location_name || existing?.city || `Sticker #${id}`,
            },
            before: existing
                ? {
                    location_name: existing.location_name,
                    status: existing.status,
                    city: existing.city,
                    country: existing.country,
                    address: existing.address,
                }
                : undefined,
        });

        return { success: true };
    },
});

export async function deleteSticker(id: number): Promise<DeleteStickerResult> {
    return executeDeleteSticker(id);
}

const executeUpdateSticker = withBeheerAction<
    { id: number; data: Partial<{ [key: string]: unknown }> },
    { id: number; data: Partial<{ [key: string]: unknown }> },
    UpdateStickerResult
>({
    actionName: 'beheer-stickers.updateSticker',
    feature: 'stickers',
    fallbackErrorMessage: 'Fout bij bijwerken van sticker.',
    audit: { action: 'systeem.sticker.updated' },
    handler: async ({ id, data }, ctx) => {
        const existingRows = await db.select().from(schema.Stickers).where(eq(schema.Stickers.id, id)).limit(1);
        const existing = existingRows.at(0);

        const updated = await db.update(schema.Stickers).set(data).where(eq(schema.Stickers.id, id)).returning();
        const updatedRow = updated.at(0);
        revalidatePath('/beheer/stickers');
        revalidatePath('/stickers');
        revalidateTag('stickers', 'max');

        ctx.setAudit({
            resource: {
                type: 'sticker',
                id: String(id),
                label: updatedRow?.location_name || existing?.location_name || `Sticker #${id}`,
            },
            before: existing
                ? {
                    location_name: existing.location_name,
                    status: existing.status,
                    description: existing.description,
                    city: existing.city,
                    country: existing.country,
                    address: existing.address,
                }
                : undefined,
            after: data,
        });

        return { success: true, data: updatedRow };
    },
});

export async function updateSticker(
    id: number,
    data: Partial<{ [key: string]: unknown }>
): Promise<UpdateStickerResult> {
    return executeUpdateSticker({ id, data });
}
