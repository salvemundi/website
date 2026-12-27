import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import * as relations from './relations';

const dbUser = process.env.DB_USER;
const dbPassword = process.env.DB_PASSWORD;
const dbHost = process.env.DB_HOST || process.env.VPN_IP;
const dbPort = process.env.DB_PORT;
const dbName = process.env.DB_NAME;

const connectionString = process.env.DATABASE_URL || (dbUser && dbPassword && dbHost && dbPort && dbName ? `postgres://${encodeURIComponent(dbUser)}:${encodeURIComponent(dbPassword)}@${dbHost}:${dbPort}/${dbName}` : undefined);

if (!connectionString) {
    throw new Error('Database connection configuration is incomplete');
}

const globalForDb = globalThis as unknown as {
    conn: postgres.Sql | undefined;
};

function resolvePoolMax(envValue: string | undefined, fallback: number): number {
    if (!envValue) return fallback;
    const parsed = Number.parseInt(envValue, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const poolMax = resolvePoolMax(
    process.env.DB_POOL_MAX,
    process.env.NODE_ENV === 'production' ? 8 : 2
);

const client = globalForDb.conn ?? postgres(connectionString, {
    prepare: false,
    max: poolMax,
    idle_timeout: 20,
    connect_timeout: 10,
});
if (process.env.NODE_ENV !== 'production') globalForDb.conn = client;

export const fullSchema = { ...schema, ...relations };
export const db = drizzle(client, { schema: fullSchema });

export { client };
export * from './schema';
export * from './relations';
export * from './payment-visibility';
export * from './webshop-stock';
export { fullSchema as schema };
export * from 'drizzle-orm';