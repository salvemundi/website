import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const TESTS_DIR = import.meta.dir;
const REPO_ROOT = join(TESTS_DIR, '..');
const SELF_FILENAME = 'test-hygiene.test.ts';

const MOCK_MODULE_ARG_RE = /\bmock\.module\(\s*(`[^`]*`|'[^']*'|"[^"]*")/g;
const BUN_RUN_SCRIPT_RE = /\bbun\s+run\s+([^\s`'")]+)/g;

describe('test- en script-hygiëne', () => {
    it('verbiedt Windows-onveilige template-literals en relatieve paden in mock.module()', () => {
        const testFiles = readdirSync(TESTS_DIR)
            .filter((name) => name !== SELF_FILENAME && /\.test\.(?:ts|mjs)$/.test(name))
            .sort();

        expect(testFiles.length).toBeGreaterThan(0);

        const violations: string[] = [];

        for (const file of testFiles) {
            const lines = readFileSync(join(TESTS_DIR, file), 'utf8').split(/\r?\n/);

            for (let index = 0; index < lines.length; index++) {
                const line = lines[index] ?? '';
                for (const match of line.matchAll(MOCK_MODULE_ARG_RE)) {
                    const rawArg = match[1] ?? '';
                    const isTemplateWithSlash = rawArg.startsWith('`') && rawArg.includes('/');
                    const inner = rawArg.slice(1, -1);
                    const isRelativePath = inner.startsWith('./') || inner.startsWith('../');

                    if (isTemplateWithSlash || isRelativePath) {
                        violations.push(
                            `tests/${file}:${index + 1}: onveilig mock.module()-pad ${rawArg} — gebruik een '@/...'-alias, package-naam of path.join(...)`
                        );
                    }
                }
            }
        }

        expect(violations).toEqual([]);
    });

    it('verifieert dat alle root "bun run <script>"-verwijzingen in AGENTS.md bestaan in root package.json', () => {
        const rootPackageJson = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
            scripts?: Record<string, string>;
        };
        const availableScripts = new Set(Object.keys(rootPackageJson.scripts ?? {}));
        const lines = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8').split(/\r?\n/);

        const referencedScripts: string[] = [];
        const missing: string[] = [];

        for (let index = 0; index < lines.length; index++) {
            const line = lines[index] ?? '';
            for (const match of line.matchAll(BUN_RUN_SCRIPT_RE)) {
                const script = match[1] ?? '';
                if (!script || script.startsWith('-') || script.includes('<') || script.includes('>')) {
                    continue;
                }
                referencedScripts.push(script);
                if (!availableScripts.has(script)) {
                    missing.push(
                        `AGENTS.md:${index + 1}: "bun run ${script}" bestaat niet in scripts van root package.json`
                    );
                }
            }
        }

        expect(referencedScripts.length).toBeGreaterThan(0);
        expect(missing).toEqual([]);
    });
});
