import type { BetterAuthPlugin } from "better-auth";
import { Pool } from "pg";
import { beforeHandler, afterHandler } from "./redis-session/handlers";
import { type AuthContext } from "./redis-session/types";
import { safeConsoleError } from '@/server/utils/logger';
import { extractHeadersSafely, extractSessionTokenFromHeaders } from "./redis-session/utils";
import { getReadyRedis, markRedisUnavailable } from "@/server/auth/redis-client";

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
                            return typeof path === 'string' && (path.includes("sign-out") || path.includes("revoke-session"));
                        } catch {
                            return false;
                        }
                    },
                    handler: async (ctx: AuthContext) => {
                        try {
                            const requestHeaders = extractHeadersSafely(ctx);
                            if (requestHeaders) {
                                const token = extractSessionTokenFromHeaders(requestHeaders);

                                if (token) {
                                    const redis = getReadyRedis();
                                    if (redis) {
                                        await redis.del(`session:${token}`);
                                    }
                                }
                            }
                        } catch (error: unknown) {
                            const typedError = error instanceof Error ? error : new Error(String(error));
                            markRedisUnavailable(typedError.message, '[redis-session-plugin.ts][sign-out]');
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