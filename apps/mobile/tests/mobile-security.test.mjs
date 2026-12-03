import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyPKCE, validChallenge, hashMobileToken, newMobileToken, isNativeToken, MOBILE_CALLBACK, newOpaqueCode, validBrowserFlowCookie } from '../../frontend/src/server/mobile/security.ts';
import { mobileEnabled, mobileAssociationID, mobilePublicOrigin, mobilePilotUserAllowed, mobileNotificationsAvailable, mobileAllowedAuthOrigin } from '../../frontend/src/server/mobile/policy.ts';

test('native session secrets are random, hashed, and cannot be replayed using the stored value', () => {
    const first = newMobileToken();
    const second = newMobileToken();
    assert.notEqual(first, second);
    assert.equal(isNativeToken(first), true);
    assert.equal(hashMobileToken(first).startsWith('mobile-sha256:'), true);
    assert.equal(isNativeToken(hashMobileToken(first)), false);
    assert.notEqual(hashMobileToken(first), first);
    assert.notEqual(hashMobileToken(first), hashMobileToken(second));
});
test('PKCE accepts RFC7636 S256 vector and rejects modified verifier and malformed challenges', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
    assert.equal(verifyPKCE(verifier, challenge), true);
    assert.equal(verifyPKCE(verifier + 'a', challenge), false);
    assert.equal(verifyPKCE('short', challenge), false);
    assert.equal(verifyPKCE(verifier, 'A'.repeat(300)), false);
    assert.equal(validChallenge('x'.repeat(43)), true);
    assert.equal(validChallenge('x'.repeat(42)), false);
    assert.equal(verifyPKCE(verifier, createHash('sha256').update(verifier).digest('hex')), false);
});
test('mobile APIs only run in acc and prod, and only with the enable switch', () => {
    const original = { env: process.env.ENV_NAME, enabled: process.env.MOBILE_API_ENABLED };
    try {
        for (const env of ['production', '', 'development', 'preprod']) {
            process.env.ENV_NAME = env; process.env.MOBILE_API_ENABLED = 'true';
            assert.equal(mobileEnabled(), false);
        }
        process.env.ENV_NAME = 'acc'; process.env.MOBILE_API_ENABLED = 'false';
        assert.equal(mobileEnabled(), false);
        process.env.MOBILE_API_ENABLED = 'true'; assert.equal(mobileEnabled(), true);
        process.env.ENV_NAME = 'prod'; assert.equal(mobileEnabled(), true);
        process.env.MOBILE_API_ENABLED = 'false'; assert.equal(mobileEnabled(), false);
    } finally {
        if (original.env === undefined) delete process.env.ENV_NAME; else process.env.ENV_NAME = original.env;
        if (original.enabled === undefined) delete process.env.MOBILE_API_ENABLED; else process.env.MOBILE_API_ENABLED = original.enabled;
    }
});
test('callback is one fixed app-owned route, not an arbitrary redirect', () => {
    assert.equal(MOBILE_CALLBACK, 'salvemundi://auth/callback');
});

test('Apple association requires the enable switch and a valid real Apple Team ID', () => {
    const original = { env: process.env.ENV_NAME, enabled: process.env.MOBILE_API_ENABLED, team: process.env.MOBILE_APPLE_TEAM_ID };
    try {
        process.env.ENV_NAME = 'acc'; process.env.MOBILE_API_ENABLED = 'true';
        delete process.env.MOBILE_APPLE_TEAM_ID; assert.equal(mobileAssociationID(), null);
        process.env.MOBILE_APPLE_TEAM_ID = 'wrong'; assert.equal(mobileAssociationID(), null);
        process.env.MOBILE_APPLE_TEAM_ID = 'AB123CD456'; assert.equal(mobileAssociationID(), 'AB123CD456.nl.salvemundi.ios');
        process.env.ENV_NAME = 'prod'; assert.equal(mobileAssociationID(), 'AB123CD456.nl.salvemundi.ios');
        process.env.ENV_NAME = 'production'; assert.equal(mobileAssociationID(), null);
    } finally {
        for (const [key, value] of [['ENV_NAME', original.env], ['MOBILE_API_ENABLED', original.enabled], ['MOBILE_APPLE_TEAM_ID', original.team]]) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    }
});

test('login completion requires the flow nonce from the initiating browser', () => {
    const flow = newOpaqueCode(); const nonce = newOpaqueCode(); const hash = hashMobileToken(nonce);
    assert.equal(validBrowserFlowCookie(`${flow}.${nonce}`, flow, hash), true);
    assert.equal(validBrowserFlowCookie('', flow, hash), false);
    assert.equal(validBrowserFlowCookie(`${flow}.${newOpaqueCode()}`, flow, hash), false);
    assert.equal(validBrowserFlowCookie(`${newOpaqueCode()}.${nonce}`, flow, hash), false);
});

test('complete native auth flow against camelCase and snake_case session schemas', () => {
    const testFile = fileURLToPath(new URL('./mobile-auth-flow.test.mjs', import.meta.url));
    const result = spawnSync(process.execPath, ['test', testFile], {
        encoding: 'utf8', timeout: 60000, maxBuffer: 2 * 1024 * 1024
    });
    assert.equal(result.status, 0, `${result.error?.message || ''}\n${result.stdout}\n${result.stderr}`);
});

test('pilot allowlist applies on acceptance only; production is open, origins and notifications follow the environment', () => {
    const keys = ['ENV_NAME', 'MOBILE_API_ENABLED', 'MOBILE_PILOT_ALLOWED_USER_IDS'];
    const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    const member = '11111111-1111-4111-8111-111111111111';
    try {
        process.env.MOBILE_API_ENABLED = 'true'; delete process.env.MOBILE_PILOT_ALLOWED_USER_IDS;
        process.env.ENV_NAME = 'acc';
        assert.equal(mobilePilotUserAllowed(member), false, 'acc without allowlist allows nobody');
        assert.equal(mobilePublicOrigin(), 'https://acc.salvemundi.nl');
        assert.equal(mobileNotificationsAvailable(), true);
        process.env.MOBILE_PILOT_ALLOWED_USER_IDS = member; assert.equal(mobilePilotUserAllowed(member), true);
        process.env.ENV_NAME = 'prod'; delete process.env.MOBILE_PILOT_ALLOWED_USER_IDS;
        assert.equal(mobilePilotUserAllowed(member), true, 'production has no pilot list');
        assert.equal(mobilePilotUserAllowed(''), false);
        assert.equal(mobilePublicOrigin(), 'https://salvemundi.nl');
        assert.equal(mobileNotificationsAvailable(), false, 'push stays an acceptance pilot');
        process.env.ENV_NAME = 'production';
        assert.equal(mobilePilotUserAllowed(member), false, 'unknown environment names keep the pilot gate');
    } finally {
        for (const key of keys) { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; }
    }
});

test('mobileAllowedAuthOrigin rejects localhost in production and unknown environments', () => {
    const originalEnv = process.env.ENV_NAME;
    try {
        process.env.ENV_NAME = 'prod';
        assert.equal(mobileAllowedAuthOrigin('https://salvemundi.nl'), true);
        assert.equal(mobileAllowedAuthOrigin('http://localhost:3000'), false);
        assert.equal(mobileAllowedAuthOrigin('http://127.0.0.1:3000'), false);
        assert.equal(mobileAllowedAuthOrigin('https://acc.salvemundi.nl'), false);

        process.env.ENV_NAME = 'acc';
        assert.equal(mobileAllowedAuthOrigin('https://acc.salvemundi.nl'), true);
        assert.equal(mobileAllowedAuthOrigin('http://localhost:3000'), true);
        assert.equal(mobileAllowedAuthOrigin('http://127.0.0.1:3000'), true);
        assert.equal(mobileAllowedAuthOrigin('http://localhost:3000/evil'), false);
        assert.equal(mobileAllowedAuthOrigin('http://user:pass@localhost:3000'), false);
        assert.equal(mobileAllowedAuthOrigin('https://salvemundi.nl'), false);
        assert.equal(mobileAllowedAuthOrigin('not-a-url'), false);

        process.env.ENV_NAME = '';
        assert.equal(mobileAllowedAuthOrigin('http://localhost:3000'), false);
        assert.equal(mobileAllowedAuthOrigin('https://salvemundi.nl'), false);
    } finally {
        if (originalEnv === undefined) delete process.env.ENV_NAME;
        else process.env.ENV_NAME = originalEnv;
    }
});
