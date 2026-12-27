import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSafeRedirectUrl } from './safe-redirect';

void describe('isSafeRedirectUrl', () => {
    void it('allows relative paths and http/https URLs', () => {
        assert.equal(isSafeRedirectUrl('/activiteiten'), true);
        assert.equal(isSafeRedirectUrl('/reis/bevestiging?tr=abc123'), true);
        assert.equal(isSafeRedirectUrl('https://salvemundi.nl/activiteiten'), true);
        assert.equal(isSafeRedirectUrl('http://localhost:3000/test'), true);
    });

    void it('rejects dangerous schemes, protocol-relative URLs, and malformed strings', () => {
        assert.equal(isSafeRedirectUrl('javascript:alert(1)'), false);
        assert.equal(isSafeRedirectUrl('JAVASCRIPT:alert(1)'), false);
        assert.equal(isSafeRedirectUrl('data:text/html,<script>alert(1)</script>'), false);
        assert.equal(isSafeRedirectUrl('vbscript:msgbox(1)'), false);
        assert.equal(isSafeRedirectUrl('//evil.example/phish'), false);
        assert.equal(isSafeRedirectUrl('/\\evil.example/phish'), false);
        assert.equal(isSafeRedirectUrl(''), false);
        assert.equal(isSafeRedirectUrl('   '), false);
        assert.equal(isSafeRedirectUrl('not a url'), false);
    });
});
