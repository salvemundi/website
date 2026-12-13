import type { BetterAuthPlugin } from "better-auth";
import { Pool } from "pg";
import { beforeHandler, afterHandler } from "./redis-session/handlers";
import { type AuthContext } from "./redis-session/types";
import { safeConsoleError } from '@/server/utils/logger';
import {
    extractCachedSessionUserId,
    extractHeadersSafely,
    extractVerifiedSessionCacheKeyFromHeaders,
    getSessionCacheKey,
} from "./redis-session/utils";
import { getReadyRedis, markRedisUnavailable } from "@/server/auth/redis-client";
import { invalidateUserSessionsCache } from "./session-utils";

const USER_WIDE_INVALIDATION_PATHS = [
    "revoke-session",
    "revoke-other-sessions",
    "revoke-sessions",
    "change-password",
    "set-password",
    "change-email",
    "delete-user",
];

function isSignOutPath(path: string): boolean {
    return path.includes("sign-out");
}

function isUserWideInvalidationPath(path: string): boolean {
    return USER_WIDE_INVALIDATION_PATHS.some((segment) => path.includes(segment));
}

function extractUserIdFromContext(ctx: AuthContext): string | undefined {
    const record = ctx as { context?: { session?: { user?: { id?: unknown } } } };
    const id = record.context?.session?.user?.id;
    return typeof id === 'string' && id.trim().length > 0 ? id : undefined;
}

export function createRedisSessionPlugin(pool: Pool): BetterAuthPlugin {
    return {
        id: "session-redis-cache",
        hooks: {
            before: [
                {
                    matcher: (ctx) => {
                        try {
                            const path = (ctx as { path?: unknown }).path;
                            return typeof path === 'string' && path.includes("get-session");
                        } catch (error: unknown) {
                            safeConsoleError('[redis-session-plugin.ts][createRedisSessionPlugin] Before matcher failed:', error);
                            return false;
                        }
                    },
                    handler: async (ctx: AuthContext) => {
                        return await beforeHandler(ctx);
                    }
                },
                {
                    matcher: (ctx) => {
                        try {
                            const path = (ctx as { path?: unknown }).path;
                            return typeof path === 'string' && (isSignOutPath(path) || isUserWideInvalidationPath(path));
                        } catch {
                            return false;
                        }
                    },
                    handler: async (ctx: AuthContext) => {
                        try {
                            const path = String((ctx as { path?: unknown }).path ?? '');
                            const requestHeaders = extractHeadersSafely(ctx);
                            const cacheId = requestHeaders
                                ? extractVerifiedSessionCacheKeyFromHeaders(requestHeaders)
                                : undefined;

                            const redis = getReadyRedis();
                            if (!redis) return;

                            let userId = extractUserIdFromContext(ctx);
                            const sessionKey = cacheId ? getSessionCacheKey(cacheId) : undefined;

                            if (!userId && sessionKey && isUserWideInvalidationPath(path)) {
                                const cached = await redis.get(sessionKey);
                                if (cached) {
                                    try {
                                        userId = extractCachedSessionUserId(JSON.parse(cached));
                                    } catch {
                                        // Ignore corrupt cache payload; it will be deleted below.
                                    }
                                }
                            }

                            if (userId && isUserWideInvalidationPath(path)) {
                                await invalidateUserSessionsCache(userId);
                            }

                            if (sessionKey) {
                                await redis.del(sessionKey);
                            }
                        } catch (error: unknown) {
                            const typedError = error instanceof Error ? error : new Error(String(error));
                            markRedisUnavailable(typedError.message, '[redis-session-plugin.ts][invalidate]');
                        }
                        return;
                    }
                }
            ],
            after: [
                {
                    matcher: (ctx) => {
                        try {
                            const path = (ctx as { path?: unknown }).path;
                            return typeof path === 'string' && path.includes("get-session");
                        } catch (error: unknown) {
                            safeConsoleError('[redis-session-plugin.ts][createRedisSessionPlugin] After matcher failed:', error);
                            return false;
                        }
                    },
                    handler: async (ctx: AuthContext) => {
                        return await afterHandler(ctx, pool);
                    }
                }
            ]
        }
    };
}
