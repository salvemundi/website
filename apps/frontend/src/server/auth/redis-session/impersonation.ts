import { Pool } from "pg";
import { getReadyRedis, markRedisUnavailable } from "@/server/auth/redis-client";
import { getPermissions, type Committee } from "@/shared/lib/permissions";
import { type ExtendedUser } from "./types";
import { safeConsoleError } from '@/server/utils/logger';
import { toLocalISOString } from "@/lib/utils/date-utils";
import { isBirthdayTodayInAmsterdam } from '@/shared/lib/seasonal-effects';

export async function getImpersonatedUser(testToken: string, _pool?: Pool | null): Promise<ExtendedUser | null> {
    try {
        const redis = getReadyRedis();
        const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
        const cacheKey = `impersonation:${testToken}`;

        if (redis) {
            try {
                const cachedImp = await redis.get(cacheKey);
                if (cachedImp) {
                    const parsedUser = JSON.parse(cachedImp) as ExtendedUser;
                    parsedUser.isBirthdayToday = isBirthdayTodayInAmsterdam(parsedUser.date_of_birth);
                    return parsedUser;
                }
            } catch (cacheError: unknown) {
                const typedError = cacheError instanceof Error ? cacheError : new Error(String(cacheError));
                markRedisUnavailable(typedError.message, '[impersonation.ts][getImpersonatedUser]');
            }
        }

        if (!directusUrl) return null;

        const response = await fetch(`${directusUrl}/users/me?fields=id`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${testToken}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) return null;

        const json = await response.json() as { data: { id: string } };
        const rawImpUser = json.data;

        if (!rawImpUser.id) return null;

        const { db, schema } = await import("@salvemundi/db");
        const { eq } = await import("drizzle-orm");

        const dbUsers = await db.select({
            id: schema.directus_users.id,
            first_name: schema.directus_users.first_name,
            last_name: schema.directus_users.last_name,
            email: schema.directus_users.email,
            avatar: schema.directus_users.avatar,
            membership_status: schema.directus_users.membership_status,
            membership_expiry: schema.directus_users.membership_expiry,
            phone_number: schema.directus_users.phone_number,
            date_of_birth: schema.directus_users.date_of_birth,
            minecraft_username: schema.directus_users.minecraft_username,
            entra_id: schema.directus_users.entra_id
        }).from(schema.directus_users).where(eq(schema.directus_users.id, rawImpUser.id)).limit(1);

        if (dbUsers.length === 0) return null;

        const dbUser = dbUsers[0];
        if (!dbUser.email) return null;

        const typedCommittees: Committee[] = await db.select({
            id: schema.committees.id,
            name: schema.committees.name,
            azure_group_id: schema.committees.azure_group_id,
            is_visible: schema.committees.is_visible,
            is_leader: schema.committee_members.is_leader
        })
        .from(schema.committee_members)
        .innerJoin(schema.committees, eq(schema.committee_members.committee_id, schema.committees.id))
        .where(eq(schema.committee_members.user_id, dbUser.id));

        const perms = getPermissions(typedCommittees);

        const targetUser: ExtendedUser = {
            id: dbUser.id,
            first_name: dbUser.first_name || undefined,
            last_name: dbUser.last_name || undefined,
            name: `${dbUser.first_name || ''} ${dbUser.last_name || ''}`.trim(),
            email: dbUser.email,
            avatar: dbUser.avatar || undefined,
            membership_status: dbUser.membership_status || undefined,
            membership_expiry: toLocalISOString(dbUser.membership_expiry) || undefined,
            phone_number: dbUser.phone_number || undefined,
            date_of_birth: toLocalISOString(dbUser.date_of_birth) || undefined,
            isBirthdayToday: isBirthdayTodayInAmsterdam(dbUser.date_of_birth),
            minecraft_username: dbUser.minecraft_username || undefined,
            entra_id: dbUser.entra_id || undefined,
            committees: typedCommittees,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
            permissions: perms
        };

        const writableRedis = getReadyRedis();
        if (writableRedis) {
            try {
                await writableRedis.set(cacheKey, JSON.stringify(targetUser), 'EX', 300);
            } catch (cacheError: unknown) {
                const typedError = cacheError instanceof Error ? cacheError : new Error(String(cacheError));
                markRedisUnavailable(typedError.message, '[impersonation.ts][getImpersonatedUser]');
            }
        }
        return targetUser;
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[impersonation.ts][getImpersonatedUser] ', `Impersonation Error: ${typedError.message}`);
        return null;
    }
}