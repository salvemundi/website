import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

function stripQuotes(value: string): string {
    const trimmed = value.trim();
    if (
        (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
        return trimmed.slice(1, -1);
    }
    return trimmed;
}

function loadLocalEnvIfNeeded(currentDir: string): void {
    if (process.env.DATABASE_URL || process.env.DB_HOST || process.env.VPN_IP) {
        return;
    }

    const envPath = resolve(currentDir, '../../../apps/frontend/.env.local');
    if (!existsSync(envPath)) {
        return;
    }

    const content = readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) {
            continue;
        }
        const eqIndex = line.indexOf('=');
        if (eqIndex <= 0) {
            continue;
        }
        const key = line.slice(0, eqIndex).trim();
        const rawValue = line.slice(eqIndex + 1);
        if (key && !Object.prototype.hasOwnProperty.call(process.env, key)) {
            Reflect.set(process.env, key, stripQuotes(rawValue));
        }
    }
}

function resolveConnectionString(): string {
    const databaseUrl = process.env.DATABASE_URL ? stripQuotes(process.env.DATABASE_URL) : '';
    if (databaseUrl) {
        return databaseUrl;
    }

    const dbUser = process.env.DB_USER ? stripQuotes(process.env.DB_USER) : '';
    const dbPassword = process.env.DB_PASSWORD ? stripQuotes(process.env.DB_PASSWORD) : '';
    const dbHostRaw = process.env.DB_HOST || process.env.VPN_IP || '';
    const dbHost = dbHostRaw ? stripQuotes(dbHostRaw) : '';
    const dbPort = process.env.DB_PORT ? stripQuotes(process.env.DB_PORT) : '5432';
    const dbName = process.env.DB_NAME ? stripQuotes(process.env.DB_NAME) : '';

    if (!dbUser || !dbPassword || !dbHost || !dbPort || !dbName) {
        throw new Error('Database connection configuration is incomplete');
    }

    return `postgres://${encodeURIComponent(dbUser)}:${encodeURIComponent(dbPassword)}@${dbHost}:${dbPort}/${dbName}`;
}

async function runMigrations(): Promise<void> {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    loadLocalEnvIfNeeded(currentDir);

    const connectionString = resolveConnectionString();
    const migrationsFolder = resolve(currentDir, '../drizzle');

    const sql = postgres(connectionString, {
        max: 1,
        prepare: false,
        onnotice: () => {},
    });

    try {
        const db = drizzle(sql);
        await migrate(db, { migrationsFolder });
        process.stdout.write('Drizzle database migrations applied successfully.\n');
    } finally {
        await sql.end({ timeout: 5 });
    }
}

runMigrations().catch((error: unknown) => {
    const message = error instanceof Error ? error.stack || error.message : String(error);
    process.stderr.write(`Database migration failed: ${message}\n`);
    process.exitCode = 1;
});
