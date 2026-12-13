import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    isMinifiedReactError,
    resolveUserFriendlyErrorDescription,
} from '../apps/frontend/src/lib/utils/client-error-reporting';

const REPO_ROOT = join(import.meta.dir, '..');

describe('GlobalError minified React error handling (#441)', () => {
    it('detects Minified React error messages', () => {
        expect(isMinifiedReactError('Minified React error #441; visit https://react.dev/errors/441 for the full message')).toBe(true);
        expect(isMinifiedReactError('An error occurred in the Server Components render.')).toBe(false);
        expect(isMinifiedReactError(null)).toBe(false);
        expect(isMinifiedReactError(undefined)).toBe(false);
    });

    it('replaces raw Minified React error #441 with a user-friendly Dutch fallback', () => {
        const result = resolveUserFriendlyErrorDescription({
            errorMessage: 'Minified React error #441; visit https://react.dev/errors/441',
            chunkError: false,
        });
        expect(result).not.toContain('Minified React error');
        expect(result).not.toContain('react.dev');
        expect(result).toContain('Onze servers konden het verzoek niet verwerken');
    });

    it('preserves explicit custom descriptions and chunk error descriptions', () => {
        expect(
            resolveUserFriendlyErrorDescription({
                errorMessage: 'Minified React error #441',
                chunkError: false,
                description: 'Aangepaste melding',
            })
        ).toBe('Aangepaste melding');

        expect(
            resolveUserFriendlyErrorDescription({
                errorMessage: 'Failed to load chunk',
                chunkError: true,
            })
        ).toContain('Vernieuw de pagina');
    });
});

describe('AddStickerModal event safety regression guard', () => {
    it('never accesses e.currentTarget inside React setState updater callbacks', () => {
        const source = readFileSync(
            join(REPO_ROOT, 'apps/frontend/src/features/stickers/components/map/AddStickerModal.tsx'),
            'utf8'
        );
        expect(source).not.toMatch(/setFormData\(\s*\([^)]*\)\s*=>[^;]*currentTarget/);
    });
});

describe('useProfileState async transition error guard', () => {
    it('wraps updateUserProfile and uploadUserAvatar transitions in try/catch', () => {
        const source = readFileSync(
            join(REPO_ROOT, 'apps/frontend/src/hooks/use-profile-state.ts'),
            'utf8'
        );
        const tryMatches = source.match(/try\s*\{/g) ?? [];
        expect(tryMatches.length).toBeGreaterThanOrEqual(3);
        expect(source).toContain('Failed to find Server Action');
    });
});
