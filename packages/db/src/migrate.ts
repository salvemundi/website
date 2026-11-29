import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

interface JournalEntry {
    idx: number;
    version: string;
    when: number;
    tag: string;
    breakpoints: boolean;
}

interface JournalFile {
    entries: JournalEntry[];
}

const BASELINE_TAGS = new Set([
    '0000_elite_newton_destine',
    '0001_worthless_proteus',
]);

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

async function baselineIfNeeded(sql: postgres.Sql, migrationsFolder: string): Promise<void> {
    await sql.unsafe('CREATE SCHEMA IF NOT EXISTS "drizzle"');
    await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
            id SERIAL PRIMARY KEY,
            hash text NOT NULL,
            created_at bigint
        )
    `);

    const countRows = await sql<{ cnt: number }[]>`
        SELECT COUNT(*)::int AS cnt FROM "drizzle"."__drizzle_migrations"
    `;
    const countRow = countRows.at(0);
    const migrationCount = countRow ? countRow.cnt : 0;
    if (migrationCount > 0) {
        return;
    }

    const tableRows = await sql<{ has_logs: boolean; has_webshop: boolean }[]>`
        SELECT
            to_regclass('public.system_logs') IS NOT NULL AS has_logs,
            to_regclass('public.webshop_drop_windows') IS NOT NULL AS has_webshop
    `;
    const tableRow = tableRows.at(0);
    const hasLogs = tableRow ? tableRow.has_logs : false;
    const hasWebshop = tableRow ? tableRow.has_webshop : false;
    if (!hasLogs || !hasWebshop) {
        return;
    }

    const journalPath = resolve(migrationsFolder, 'meta/_journal.json');
    const journalRaw = JSON.parse(readFileSync(journalPath, 'utf8')) as unknown;
    const journal = journalRaw as JournalFile;
    if (!Array.isArray(journal.entries)) {
        throw new Error(`Invalid Drizzle journal format at ${journalPath}`);
    }

    const baselineEntries = journal.entries.filter(
        (entry) => entry.idx < 2 && BASELINE_TAGS.has(entry.tag)
    );

    if (baselineEntries.length === 0) {
        return;
    }

    await sql.begin(async (tx) => {
        for (const entry of baselineEntries) {
            const sqlPath = resolve(migrationsFolder, `${entry.tag}.sql`);
            const query = readFileSync(sqlPath, 'utf8');
            const hash = createHash('sha256').update(query).digest('hex');
            await tx.unsafe(
                'INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)',
                [hash, entry.when]
            );
        }
    });

    process.stdout.write(
        `Baselined ${baselineEntries.length} existing Drizzle migration(s) (0000, 0001).\n`
    );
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
        await baselineIfNeeded(sql, migrationsFolder);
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
