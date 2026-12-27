import { Pool } from "pg";
import { getReadyRedis, markRedisUnavailable } from "@/server/auth/redis-client";
import { getPermissions, type Committee } from "@/shared/lib/permissions";
import { type AuthContext, type ExtendedSession } from "./types";
import {
    USER_SESSIONS_INDEX_TTL_SECONDS,
    computeSessionCacheTtlSeconds,
    extractHeadersSafely,
    extractVerifiedSessionCacheKeyFromHeaders,
    getSessionCacheKey,
    getUserSessionsIndexKey,
    isCachedSessionValid,
} from "./utils";
import { getImpersonatedUser } from "./impersonation";
import { logWarn, safeConsoleError } from '@/server/utils/logger';
import { isBirthdayTodayInAmsterdam } from '@/shared/lib/seasonal-effects';

type ReturnedSessionLike = {
    response?: unknown;
    returned?: unknown;
    headers?: HeadersInit;
    status?: number;
    statusText?: string;
};

function isResponseLike(value: unknown): value is Response {
    return value instanceof Response;
}

function hasClone(value: unknown): value is { clone: () => Response } {
    return typeof value === 'object' && value !== null && 'clone' in value && typeof (value as { clone?: unknown }).clone === 'function';
}

export async function beforeHandler(ctx: AuthContext) {
    try {
        const requestHeaders = extractHeadersSafely(ctx);
        if (!requestHeaders) return;

        const cookieHeader = requestHeaders.get("cookie");
        const cacheId = extractVerifiedSessionCacheKeyFromHeaders(requestHeaders);

        if (!cacheId || (cookieHeader && cookieHeader.includes("directus_impersonation_token="))) return;

        const redis = getReadyRedis();
        if (!redis) return;

        const sessionKey = getSessionCacheKey(cacheId);
        const cached = await redis.get(sessionKey);
        if (cached) {
            let parsed: unknown;
            try {
                parsed = JSON.parse(cached);
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                logWarn(`[handlers.ts][beforeHandler] JSON Parse Error: ${typedError.message}`);
                await redis.del(sessionKey).catch(() => {});
                return;
            }

            const finalSession = (parsed && typeof parsed === 'object' && 'response' in parsed)
                ? (parsed as { response: ExtendedSession }).response
                : parsed as Partial<ExtendedSession> | null | undefined;

            if (!isCachedSessionValid(finalSession)) {
                await redis.del(sessionKey).catch(() => {});
                return;
            }

            const validatedSession = finalSession as ExtendedSession;
            validatedSession.user.isBirthdayToday = isBirthdayTodayInAmsterdam(validatedSession.user.date_of_birth);
            return { response: validatedSession };
        }
    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        markRedisUnavailable(typedError.message, '[handlers.ts][beforeHandler]');
        return;
    }
}

export async function afterHandler(ctx: AuthContext, pool: Pool) {
    const context = ctx as AuthContext & ReturnedSessionLike & { context?: ReturnedSessionLike };
    const returned = context.context?.returned || context.response || context.returned;

    try {
        let sessionData: unknown = null;

        if (hasClone(returned)) {
            try {
                sessionData = await returned.clone().json();
            } catch (error: unknown) {
                const typedError = error instanceof Error ? error : new Error(String(error));
                safeConsoleError('[handlers.ts][afterHandler] ', `Clone/JSON error: ${typedError.message}`);
                return {
                    response: context.response || returned,
                    headers: context.headers || null
                };
            }
        } else {
            sessionData = returned;
        }

        if (sessionData && typeof sessionData === 'object' && 'response' in sessionData) {
            sessionData = (sessionData as { response?: unknown }).response;
        }

        if (!sessionData || typeof sessionData !== 'object' || !('user' in sessionData) || !sessionData.user) {
            return {
                response: context.response || returned || null,
                headers: context.headers || null
            };
        }

        const sessionWithUser = sessionData as ExtendedSession;
        const userId = sessionWithUser.user.id;
        if (!userId) {
            return {
                response: context.response || returned || null,
                headers: context.headers || null
            };
        }

        const { db, schema } = await import("@salvemundi/db");
        const { eq } = await import("drizzle-orm");
        const typedCommittees: Committee[] = await db.select({
            id: schema.committees.id,
            name: schema.committees.name,
            azure_group_id: schema.committees.azure_group_id,
            is_visible: schema.committees.is_visible,
            is_leader: schema.committee_members.is_leader
        })
        .from(schema.committee_members)
        .innerJoin(schema.committees, eq(schema.committee_members.committee_id, schema.committees.id))
        .where(eq(schema.committee_members.user_id, userId));

        sessionWithUser.user.committees = typedCommittees;
        Object.assign(sessionWithUser.user, {
            permissions: getPermissions(typedCommittees),
            isBirthdayToday: isBirthdayTodayInAmsterdam(sessionWithUser.user.date_of_birth),
        });

        if (!sessionWithUser.user.name && (sessionWithUser.user.first_name || sessionWithUser.user.last_name)) {
            sessionWithUser.user.name = `${sessionWithUser.user.first_name || ''} ${sessionWithUser.user.last_name || ''}`.trim();
        }

        const requestHeaders = extractHeadersSafely(ctx);
        if (requestHeaders) {
            const cookies = requestHeaders.get("cookie") || "";
            let testToken: string | undefined = undefined;
            const cookieParts = cookies.split("directus_impersonation_token=");
            if (cookieParts.length > 1) {
                const part = cookieParts[1];
                if (part) {
                    testToken = part.split(";")[0];
                }
            }
            const canImpersonate = sessionWithUser.user.permissions?.includes('impersonate');

            if (testToken && canImpersonate) {
                const targetUser = await getImpersonatedUser(testToken, pool);
                if (targetUser) {
                    sessionWithUser.impersonatedBy = {
                        id: sessionWithUser.user.id,
                        name: sessionWithUser.user.name || sessionWithUser.user.email,
                        email: sessionWithUser.user.email,
                        canImpersonate
                    };
                    sessionWithUser.user = { ...targetUser, emailVerified: true, createdAt: new Date(), updatedAt: new Date() };
                }
            }

            const cacheId = extractVerifiedSessionCacheKeyFromHeaders(requestHeaders);
            const ttlSeconds = computeSessionCacheTtlSeconds(sessionWithUser);

            if (cacheId && ttlSeconds > 0 && !sessionWithUser.impersonatedBy) {
                const redis = getReadyRedis();
                if (redis) {
                    const sessionKey = getSessionCacheKey(cacheId);
                    const userIndexKey = getUserSessionsIndexKey(userId);
                    try {
                        await redis.set(sessionKey, JSON.stringify(sessionWithUser), 'EX', ttlSeconds);
                        await redis.sadd(userIndexKey, sessionKey);
                        await redis.expire(userIndexKey, USER_SESSIONS_INDEX_TTL_SECONDS);
                    } catch (error: unknown) {
                        const typedError = error instanceof Error ? error : new Error(String(error));
                        markRedisUnavailable(typedError.message, '[handlers.ts][afterHandler]');
                    }
                }
            }
        }

        const isResponse = returned && typeof returned === 'object' &&
            (isResponseLike(returned) || hasClone(returned));

        if (isResponse) {
            const newResponse = new Response(JSON.stringify(sessionWithUser), {
                status: context.status || 200,
                statusText: context.statusText || 'OK',
                headers: context.headers
            });
            return {
                response: newResponse,
                headers: newResponse.headers
            };
        }

        const originalHeaders = (returned && typeof returned === 'object' && 'headers' in returned)
            ? (returned as { headers?: HeadersInit }).headers
            : null;

        return {
            response: sessionWithUser,
            headers: originalHeaders
        };

    } catch (error: unknown) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[handlers.ts][afterHandler] ', `Critical Error: ${typedError.message}`);
        return {
            response: context.response || returned || null,
            headers: context.headers || null
        };
    }
}