'use server';

import { getEnrichedSession } from '@/server/auth/auth-utils';
import { revalidateTag, revalidatePath } from "next/cache";

import { isActiveMember } from "@salvemundi/validations";

import { db, schema } from '@salvemundi/db';
import { eq, desc, asc, and, sql } from 'drizzle-orm';
import { z } from 'zod';
import { safeConsoleError } from '@/server/utils/logger';
import { uploadToDirectus } from '@/server/utils/media';

export interface StickerLeaderboardEntry {
    id: string;
    name: string;
    count: number;
    rank: number;
}

export interface StickerLeaderboardData {
    top5: StickerLeaderboardEntry[];
    currentUserEntry: StickerLeaderboardEntry | null;
}

const stickerCreateSchema = z.object({
    latitude: z.number(),
    longitude: z.number(),
    location_name: z.string(),
    description: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    country: z.string().nullable().optional(),
    image: z.string().nullable().optional(),
});

export async function getStickerLeaderboardTop5(): Promise<StickerLeaderboardData> {
    const session = await getEnrichedSession();
    const user = session?.user;
    if (!user || !isActiveMember(user)) {
        return { top5: [], currentUserEntry: null };
    }

    const countExpr = sql<number>`count(${schema.Stickers.id})::int`;

    const rows = await db
        .select({
            id: schema.directus_users.id,
            first_name: schema.directus_users.first_name,
            last_name: schema.directus_users.last_name,
            count: countExpr,
        })
        .from(schema.Stickers)
        .innerJoin(schema.directus_users, eq(schema.Stickers.user_created, schema.directus_users.id))
        .where(eq(schema.Stickers.status, 'published'))
        .groupBy(
            schema.directus_users.id,
            schema.directus_users.first_name,
            schema.directus_users.last_name,
        )
        .orderBy(desc(countExpr), asc(schema.directus_users.first_name), asc(schema.directus_users.id))
        .limit(5);

    const top5: StickerLeaderboardEntry[] = rows.map((row, idx) => ({
        id: String(row.id),
        name: `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim() || 'Lid',
        count: Number(row.count),
        rank: idx + 1,
    }));

    const currentUserId = String(user.id);
    if (top5.some((entry) => entry.id === currentUserId)) {
        return { top5, currentUserEntry: null };
    }

    const myCountRows = await db
        .select({ count: countExpr })
        .from(schema.Stickers)
        .where(and(eq(schema.Stickers.status, 'published'), eq(schema.Stickers.user_created, user.id)));

    const myCount = myCountRows.length > 0 ? Number(myCountRows[0].count) : 0;
    if (myCount <= 0) {
        return { top5, currentUserEntry: null };
    }

    const myFirstName = user.first_name ?? '';
    const rankRes = await db.execute<{ ahead: number }>(sql`
        SELECT count(*)::int AS ahead
        FROM (
            SELECT
                s.user_created AS uid,
                count(s.id)::int AS cnt,
                coalesce(u.first_name, '') AS fname
            FROM "Stickers" s
            INNER JOIN directus_users u ON u.id = s.user_created
            WHERE s.status = 'published'
            GROUP BY s.user_created, u.first_name
        ) ranked
        WHERE ranked.cnt > ${myCount}
           OR (ranked.cnt = ${myCount} AND (ranked.fname < ${myFirstName} OR (ranked.fname = ${myFirstName} AND ranked.uid::text < ${currentUserId})))
    `);

    const aheadCount = rankRes.length > 0 ? Number(rankRes[0].ahead) : 0;
    const currentUserEntry: StickerLeaderboardEntry = {
        id: currentUserId,
        name: `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || 'Jij',
        count: myCount,
        rank: aheadCount + 1,
    };

    return { top5, currentUserEntry };
}

export async function createStickerPublic(data: unknown) {
    const session = await getEnrichedSession();

    if (!session?.user || !isActiveMember(session.user)) {
        throw new Error('Je moet een actief lid zijn om een sticker toe te voegen.');
    }

    const { enforceRateLimit } = await import('@/server/utils/ratelimit');
    await enforceRateLimit('sticker-create', 5, 300, 'Te veel stickers geplaatst. Probeer het later opnieuw.');

    const parsed = stickerCreateSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: 'Ongeldige stickergegevens.' };
    }

    const payload = {
        ...parsed.data,
        status: 'published',
        user_created: session.user.id,
        date_created: new Date().toISOString()
    };

    try {
        const inserted = await db.insert(schema.Stickers).values(payload).returning();
        
        revalidatePath('/beheer/stickers');
        revalidatePath('/stickers');
        revalidateTag('stickers', 'max');
        return { success: true, data: inserted[0] };
    } catch (error) {
        safeConsoleError(`[stickers.actions.ts][createStickerPublic] Error while creating sticker:`, error);
        return { success: false, error: 'Kon sticker niet opslaan.' };
    }
}

export async function uploadFileAction(formData: FormData): Promise<{ success: true; data: string } | { success: false; error: string }> {
    const session = await getEnrichedSession();
    if (!session?.user || !isActiveMember(session.user)) {
        throw new Error('Niet geautoriseerd: Je moet een actief lid zijn om bestanden te uploaden.');
    }

    const { enforceRateLimit } = await import('@/server/utils/ratelimit');
    await enforceRateLimit('file-upload', 5, 300, 'Te veel bestanden geüpload. Probeer het later opnieuw.');
    const file = formData.get('file') as File | null;
    if (!file) return { success: false, error: 'Geen bestand gevonden in upload.' };

    try {
        const uploadResult = await uploadToDirectus(file);
        if (!uploadResult.success) {
            return { success: false, error: uploadResult.error };
        }
        
        if (!uploadResult.id) {
            return { success: false, error: 'Foto upload mislukt op de server (geen ID teruggekregen).' };
        }

        return { success: true, data: uploadResult.id };
    } catch (error) {
        safeConsoleError(`[stickers.actions.ts][uploadFileAction] Error while uploading file:`, error);
        return { success: false, error: 'Foto upload mislukt op de server.' };
    }
}
