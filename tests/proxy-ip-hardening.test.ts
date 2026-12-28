import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
    extractTrustedClientIp,
    getTrustedProxyMode,
    isValidIpAddress,
    resolveClientIpFromHeaders,
    resolveTrustedOrigin,
} from '../apps/frontend/src/server/security/client-ip';

describe('client-ip trusted proxy extraction (H2)', () => {
    const originalMode = process.env.TRUSTED_PROXY_MODE;
    const originalTrustProxy = process.env.TRUST_PROXY;
    const originalPublicUrl = process.env.PUBLIC_URL;
    const originalAuthUrl = process.env.BETTER_AUTH_URL;
    const originalTrustedOrigins = process.env.BETTER_AUTH_TRUSTED_ORIGINS;

    beforeEach(() => {
        delete process.env.TRUSTED_PROXY_MODE;
        delete process.env.TRUST_PROXY;
        delete process.env.PUBLIC_URL;
        delete process.env.BETTER_AUTH_URL;
        delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;
    });

    afterEach(() => {
        if (originalMode === undefined) delete process.env.TRUSTED_PROXY_MODE;
        else process.env.TRUSTED_PROXY_MODE = originalMode;
        if (originalTrustProxy === undefined) delete process.env.TRUST_PROXY;
        else process.env.TRUST_PROXY = originalTrustProxy;
        if (originalPublicUrl === undefined) delete process.env.PUBLIC_URL;
        else process.env.PUBLIC_URL = originalPublicUrl;
        if (originalAuthUrl === undefined) delete process.env.BETTER_AUTH_URL;
        else process.env.BETTER_AUTH_URL = originalAuthUrl;
        if (originalTrustedOrigins === undefined) delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;
        else process.env.BETTER_AUTH_TRUSTED_ORIGINS = originalTrustedOrigins;
    });

    it('defaults TRUSTED_PROXY_MODE to none and refuses spoofed headers', () => {
        expect(getTrustedProxyMode()).toBe('none');

        const headers = new Headers({
            'x-forwarded-for': '1.2.3.4, 5.6.7.8',
            'x-real-ip': '9.9.9.9',
            'cf-connecting-ip': '8.8.8.8',
            'x-trusted-ip': '7.7.7.7',
        });

        expect(extractTrustedClientIp(headers)).toBe('unknown');

        // When TRUST_PROXY=true is present without TRUSTED_PROXY_MODE, safely falls back to nginx mode
        process.env.TRUST_PROXY = 'true';
        expect(getTrustedProxyMode()).toBe('nginx');
        expect(extractTrustedClientIp(headers)).toBe('9.9.9.9');

        // Explicit TRUSTED_PROXY_MODE=none overrides TRUST_PROXY=true
        process.env.TRUSTED_PROXY_MODE = 'none';
        expect(getTrustedProxyMode()).toBe('none');
    });

    it('in cloudflare mode trusts CF-Connecting-IP and ignores spoofed X-Forwarded-For', () => {
        const headers = new Headers({
            'x-forwarded-for': '1.2.3.4, 5.6.7.8',
            'cf-connecting-ip': '203.0.113.42',
            'x-real-ip': '198.51.100.1',
        });

        expect(extractTrustedClientIp(headers, 'cloudflare')).toBe('203.0.113.42');

        const ipv6Headers = new Headers({
            'cf-connecting-ip': '2001:db8::1',
        });
        expect(extractTrustedClientIp(ipv6Headers, 'cloudflare')).toBe('2001:db8::1');

        const forgedHeaders = new Headers({
            'cf-connecting-ip': 'not-an-ip; drop table',
            'x-forwarded-for': '1.2.3.4',
        });
        expect(extractTrustedClientIp(forgedHeaders, 'cloudflare')).toBe('unknown');
    });

    it('in nginx mode trusts X-Real-IP, ignores CF-Connecting-IP, and uses rightmost X-Forwarded-For', () => {
        const withRealIp = new Headers({
            'cf-connecting-ip': '8.8.8.8',
            'x-real-ip': '198.51.100.25',
            'x-forwarded-for': '1.2.3.4, 198.51.100.25',
        });
        expect(extractTrustedClientIp(withRealIp, 'nginx')).toBe('198.51.100.25');

        const xffOnly = new Headers({
            'cf-connecting-ip': '8.8.8.8',
            'x-forwarded-for': '1.2.3.4, 198.51.100.99',
        });
        expect(extractTrustedClientIp(xffOnly, 'nginx')).toBe('198.51.100.99');
    });

    it('resolveClientIpFromHeaders accepts valid x-trusted-ip and rejects injected values', () => {
        expect(isValidIpAddress('198.51.100.10')).toBe(true);
        expect(isValidIpAddress('999.999.999.999')).toBe(false);
        expect(isValidIpAddress('1.2.3.4\r\nX-Injected: 1')).toBe(false);

        const validTrusted = new Headers({ 'x-trusted-ip': '198.51.100.10' });
        expect(resolveClientIpFromHeaders(validTrusted, 'none')).toBe('198.51.100.10');

        const badTrusted = new Headers({ 'x-trusted-ip': 'spoofed-garbage' });
        expect(resolveClientIpFromHeaders(badTrusted, 'none')).toBe('unknown');
    });

    it('resolveTrustedOrigin prefers PUBLIC_URL and blocks spoofed X-Forwarded-Host / Host headers', () => {
        process.env.PUBLIC_URL = 'https://salvemundi.nl/';
        const poisoned = new Headers({
            'x-forwarded-host': 'evil.attacker.tld',
            'x-forwarded-proto': 'https',
            host: 'evil.attacker.tld',
        });
        expect(resolveTrustedOrigin(poisoned, 'https://fallback.example', 'cloudflare')).toBe(
            'https://salvemundi.nl'
        );

        delete process.env.PUBLIC_URL;
        process.env.BETTER_AUTH_TRUSTED_ORIGINS = 'https://salvemundi.nl,https://acc.salvemundi.nl';
        process.env.BETTER_AUTH_URL = 'https://salvemundi.nl';

        // Untrusted X-Forwarded-Host is rejected and falls back to BETTER_AUTH_URL
        expect(resolveTrustedOrigin(poisoned, undefined, 'cloudflare')).toBe('https://salvemundi.nl');

        // Allowlisted X-Forwarded-Host is accepted when TRUSTED_PROXY_MODE !== 'none'
        const allowedAcc = new Headers({
            'x-forwarded-host': 'acc.salvemundi.nl',
            'x-forwarded-proto': 'https',
        });
        expect(resolveTrustedOrigin(allowedAcc, undefined, 'nginx')).toBe('https://acc.salvemundi.nl');

        // In 'none' mode, X-Forwarded-Host is ignored even if allowlisted
        expect(resolveTrustedOrigin(allowedAcc, undefined, 'none')).toBe('https://salvemundi.nl');
    });
});
