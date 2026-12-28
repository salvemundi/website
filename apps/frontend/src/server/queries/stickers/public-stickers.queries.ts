import 'server-only';

import { getEnrichedSession } from '@/server/auth/auth-utils';
import { isActiveMember, stickerPublicSchema, type StickerPublic } from '@salvemundi/validations';
import { db, schema } from '@salvemundi/db';
import { eq, desc } from 'drizzle-orm';
import { z } from 'zod';

const stickerListSchema = z.array(stickerPublicSchema);

export async function getPublicStickers(): Promise<StickerPublic[]> {
    const session = await getEnrichedSession();
    const isLoggedIn = isActiveMember(session?.user);

    if (!isLoggedIn) {
        const rows = await db
            .select()
            .from(schema.Stickers)
            .where(eq(schema.Stickers.status, 'published'))
            .orderBy(desc(schema.Stickers.date_created));

        const mapped = rows.map((s) => ({
            id: Number(s.id),
            latitude: Number(s.latitude),
            longitude: Number(s.longitude),
            location_name: s.location_name || '',
            description: s.description || '',
            city: s.city || '',
            country: s.country || '',
            image: s.image || null,
            date_created: s.date_created ? String(s.date_created) : '',
            user_created: null,
            address: s.address || null,
            status: s.status || null,
        }));

        return stickerListSchema.parse(mapped);
    }

    const rows = await db
        .select({
            s: schema.Stickers,
            u: {
                id: schema.directus_users.id,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
                avatar: schema.directus_users.avatar
            }
        })
        .from(schema.Stickers)
        .leftJoin(schema.directus_users, eq(schema.Stickers.user_created, schema.directus_users.id))
        .where(eq(schema.Stickers.status, 'published'))
        .orderBy(desc(schema.Stickers.date_created));

    const mapped = rows.map((row) => ({
        id: Number(row.s.id),
        latitude: Number(row.s.latitude),
        longitude: Number(row.s.longitude),
        location_name: row.s.location_name || '',
        description: row.s.description || '',
        city: row.s.city || '',
        country: row.s.country || '',
        image: row.s.image || null,
        date_created: row.s.date_created ? String(row.s.date_created) : '',
        user_created: (row.u && row.u.id) ? {
            id: row.u.id,
            first_name: row.u.first_name,
            last_name: row.u.last_name,
            avatar: row.u.avatar
        } : null,
        address: row.s.address || null,
        status: row.s.status || null
    }));

    return stickerListSchema.parse(mapped);
}
