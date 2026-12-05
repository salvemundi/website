'use server';

import { revalidateTag, revalidatePath } from "next/cache";
import { logFrontendAction } from "@/server/utils/audit-logger";
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { safeConsoleError } from '@/server/utils/logger';

import { requireBeheerFeature } from '@/server/auth/auth-utils';

async function requireStickerBeheer() {
    const { user } = await requireBeheerFeature('stickers');
    return user;
}

export async function getStickers() {
    await requireStickerBeheer();

    try {
        const rows = await db.query.Stickers.findMany({
            with: {
                directus_user_user_created: {
                    columns: {
                        id: true,
                        first_name: true,
                        last_name: true,
                        avatar: true,
                        email: true
                    }
                }
            },
            orderBy: (stickers, { desc }) => [desc(stickers.date_created)]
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
            user_created: s.directus_user_user_created ? {
                id: s.directus_user_user_created.id,
                first_name: s.directus_user_user_created.first_name,
                last_name: s.directus_user_user_created.last_name,
                avatar: s.directus_user_user_created.avatar,
                email: s.directus_user_user_created.email
            } : null
        }));
    } catch (error: unknown) {
        safeConsoleError('[beheer-stickers.actions.ts][getStickers] Failed to fetch stickers:', error);
        throw new Error('Could not fetch stickers');
    }
}

export async function deleteSticker(id: number) {
    await requireStickerBeheer();

    try {
        const existingRows = await db.select().from(schema.Stickers).where(eq(schema.Stickers.id, id)).limit(1);
        const existing = existingRows.at(0);

        await db.delete(schema.Stickers).where(eq(schema.Stickers.id, id));
        revalidatePath('/beheer/stickers');
        revalidatePath('/stickers');
        revalidateTag('stickers', 'max');

        await logFrontendAction({
            action: 'systeem.sticker.deleted',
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
    } catch (error: unknown) {
        safeConsoleError(`[beheer-stickers.actions.ts][deleteSticker] Failed to delete sticker ${id}:`, error);
        throw new Error('Could not delete sticker');
    }
}

export async function updateSticker(id: number, data: Partial<{ [key: string]: unknown }>) {
    await requireStickerBeheer();

    try {
        const existingRows = await db.select().from(schema.Stickers).where(eq(schema.Stickers.id, id)).limit(1);
        const existing = existingRows.at(0);

        const updated = await db.update(schema.Stickers).set(data).where(eq(schema.Stickers.id, id)).returning();
        const updatedRow = updated.at(0);
        revalidatePath('/beheer/stickers');
        revalidatePath('/stickers');
        revalidateTag('stickers', 'max');

        await logFrontendAction({
            action: 'systeem.sticker.updated',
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

        return updatedRow;
    } catch (error: unknown) {
        safeConsoleError(`[beheer-stickers.actions.ts][updateSticker] Failed to update sticker ${id}:`, error);
        throw new Error('Could not update sticker');
    }
}