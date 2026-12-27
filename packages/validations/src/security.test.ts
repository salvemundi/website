import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { timingSafeCompare } from './security';

void describe('timingSafeCompare boundary and UTF-8 cases', () => {
    void it('rejects null, undefined, empty strings, and whitespace-only strings', () => {
        assert.equal(timingSafeCompare(null, 'secret'), false);
        assert.equal(timingSafeCompare('secret', null), false);
        assert.equal(timingSafeCompare(null, null), false);
        assert.equal(timingSafeCompare(undefined, 'secret'), false);
        assert.equal(timingSafeCompare('secret', undefined), false);
        assert.equal(timingSafeCompare(undefined, undefined), false);
        assert.equal(timingSafeCompare('', ''), false);
        assert.equal(timingSafeCompare('', 'secret'), false);
        assert.equal(timingSafeCompare(' ', ' '), false);
        assert.equal(timingSafeCompare(' ', '  '), false);
        assert.equal(timingSafeCompare('\t\n', '  '), false);
    });

    void it('compares trimmed secrets in constant time without rejecting surrounding whitespace', () => {
        assert.equal(timingSafeCompare('secret', 'secret'), true);
        assert.equal(timingSafeCompare('secret', 'secret '), true);
        assert.equal(timingSafeCompare('  secret\n', 'secret'), true);
        assert.equal(timingSafeCompare('secret', 'secret!'), false);
        assert.equal(timingSafeCompare('short', 'a-much-longer-secret-token'), false);
    });

    void it('handles UTF-8 multi-byte characters of same and different byte lengths', () => {
        assert.equal(timingSafeCompare('🚀', '🚀'), true);
        assert.equal(timingSafeCompare('café-🔑', 'café-🔑'), true);
        assert.equal(timingSafeCompare('🚀', '🔥'), false);
        assert.equal(timingSafeCompare('€', 'a'), false);
        assert.equal(timingSafeCompare('é', 'e\u0301'), false);
        assert.equal(timingSafeCompare('a🚀b', 'a🚀c'), false);
    });
});
