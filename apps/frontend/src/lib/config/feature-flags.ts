import 'server-only';
import { cache } from 'react';
import { getRedis } from '@/server/auth/redis-client';
import { unstable_cache, unstable_noStore as noStore } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';

export const FLAGS_CACHE_KEY = 'site:disabled_routes';
const CACHE_TTL = 60;

/** Test environments (acceptance and the isolated dev environment) show every route. */
export function isAccEnvironment(): boolean {
    return process.env.ENV_NAME === 'acc' || process.env.ENV_NAME === 'dev';
}

async function fetchDisabledRoutesInternal(): Promise<string[]> {
    if (isAccEnvironment()) {
        return [];
    }

    try {
        const redis = await getRedis();
        const cached = await redis.get(FLAGS_CACHE_KEY);

        if (cached) return JSON.parse(cached) as string[];

        const rows = await db.select({ route_match: schema.feature_flags.route_match })
            .from(schema.feature_flags)
            .where(eq(schema.feature_flags.is_active, false));

        const routes = rows
            .map((flag) => flag.route_match)
            .filter((route): route is string => Boolean(route));

        await redis.set(FLAGS_CACHE_KEY, JSON.stringify(routes), 'EX', CACHE_TTL);
        return routes;
    } catch {
        return [];
    }
}

export const getDisabledRoutes = cache(async (): Promise<string[]> => {
    noStore();
    return fetchDisabledRoutesInternal();
});

export const getCachedDisabledRoutes = unstable_cache(
    async (): Promise<string[]> => fetchDisabledRoutesInternal(),
    ['layout:disabled_routes'],
    { revalidate: CACHE_TTL }
);
