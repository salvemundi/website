import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMigrationFiles } from 'drizzle-orm/migrator';

interface JournalFile {
    entries: Array<{
        idx: number;
        tag: string;
    }>;
}

describe('Drizzle migrations integrity', () => {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const migrationsFolder = resolve(currentDir, '../drizzle');

    it('loads every journal entry via Drizzle readMigrationFiles without missing SQL files', () => {
        const journalPath = resolve(migrationsFolder, 'meta/_journal.json');
        const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as JournalFile;

        expect(Array.isArray(journal.entries)).toBe(true);
        expect(journal.entries.length).toBeGreaterThan(0);

        const migrations = readMigrationFiles({ migrationsFolder });
        expect(migrations).toHaveLength(journal.entries.length);
    });

    it('has no orphaned numbered SQL migration files outside _journal.json', () => {
        const journalPath = resolve(migrationsFolder, 'meta/_journal.json');
        const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as JournalFile;
        const expectedFiles = new Set(journal.entries.map((entry) => `${entry.tag}.sql`));

        const numberedSqlFiles = readdirSync(migrationsFolder).filter((name) =>
            /^\d{4}_.+\.sql$/.test(name)
        );

        for (const fileName of numberedSqlFiles) {
            expect(expectedFiles.has(fileName)).toBe(true);
        }
    });
});
