import { describe, expect, it } from 'bun:test';
import { buildFingerprint, normalizeFingerprintMessage } from '../src/index';

describe('buildFingerprint', () => {
  it('returns a deterministic 64-character lowercase SHA-256 hex digest', () => {
    const fp1 = buildFingerprint({
      action: 'mail.message.failed',
      domain: 'mail',
      resourceType: 'email',
      resourceId: 'welcome',
      message: 'SMTP timeout',
    });
    const fp2 = buildFingerprint({
      action: 'mail.message.failed',
      domain: 'mail',
      resourceType: 'email',
      resourceId: 'welcome',
      message: 'SMTP timeout',
    });

    expect(fp1).toMatch(/^[0-9a-f]{64}$/);
    expect(fp1).toBe(fp2);
  });

  it('normalizes timestamps, UUIDs, emails, Mollie payment IDs, long hex hashes, and volatile numbers in message', () => {
    const fpA = buildFingerprint({
      action: 'finance.payment.failed',
      domain: 'finance',
      message:
        '2026-11-25T10:15:30.123Z Payment tr_WDqYK6vllg failed for 550e8400-e29b-41d4-a716-446655440000 (jan@salvemundi.nl) attempt 3 hash 0123456789abcdef0123456789abcdef',
    });
    const fpB = buildFingerprint({
      action: 'finance.payment.failed',
      domain: 'finance',
      message:
        '2026-12-01T08:00:00Z   Payment tr_99zzAA11bb failed for 11111111-2222-3333-4444-555555555555 (piet@example.org) attempt 99 hash fedcba9876543210fedcba9876543210',
    });

    expect(fpA).toBe(fpB);
    expect(
      normalizeFingerprintMessage(
        '2026-11-25T10:15:30Z tr_abc123 for 550e8400-e29b-41d4-a716-446655440000 user@test.nl retry 42'
      )
    ).toBe('<ts> <payment_id> for <uuid> <email> retry <num>');
    expect(
      normalizeFingerprintMessage(
        '2026-11-25T10:15:30.456+02:00 and 2026-11-25 timeout 3.5s'
      )
    ).toBe('<ts> and <ts> timeout <num>s');
  });

  it('preserves action, domain, resourceType, and resourceId as distinct dimensions', () => {
    const base = {
      action: 'sync.membership.provisioning_failed',
      domain: 'sync',
      resourceType: 'member',
      resourceId: 'abc-123',
      message: 'Graph API 503',
    };

    const baseline = buildFingerprint(base);
    expect(buildFingerprint({ ...base, action: 'sync.job.failed' })).not.toBe(baseline);
    expect(buildFingerprint({ ...base, domain: 'leden' })).not.toBe(baseline);
    expect(buildFingerprint({ ...base, resourceType: 'group' })).not.toBe(baseline);
    expect(buildFingerprint({ ...base, resourceId: 'abc-456' })).not.toBe(baseline);
  });

  it('normalizes 50 KB adversarial strings in linear time (< 100ms)', () => {
    const start = performance.now();
    const fp1 = buildFingerprint({
      action: 'systeem.error.unhandled',
      message: 'a'.repeat(50_000),
    });
    const fp2 = buildFingerprint({
      action: 'systeem.error.unhandled',
      message: `${'a'.repeat(50_000)}@`,
    });
    const elapsedMs = performance.now() - start;

    expect(fp1).toMatch(/^[0-9a-f]{64}$/);
    expect(fp2).toMatch(/^[0-9a-f]{64}$/);
    expect(elapsedMs).toBeLessThan(100);
  });

  it('normalizes Next.js static chunk hashes so chunk load errors on the same route share one fingerprint', () => {
    const fpChunkA = buildFingerprint({
      action: 'frontend.client_error.chunk_load',
      domain: 'frontend',
      resourceType: 'route',
      resourceId: '/activiteiten/bierproeverij',
      message: 'Failed to load chunk /_next/static/chunks/0k372y4iizcge.js from module 42',
    });
    const fpChunkB = buildFingerprint({
      action: 'frontend.client_error.chunk_load',
      domain: 'frontend',
      resourceType: 'route',
      resourceId: '/activiteiten/bierproeverij',
      message: 'Failed to load chunk /_next/static/chunks/0rte2q45prb73.js from module 99',
    });

    expect(fpChunkA).toBe(fpChunkB);
    expect(
      normalizeFingerprintMessage('Failed to load chunk /_next/static/chunks/turbopack-077hmtqrhcoji.js')
    ).toBe('failed to load chunk /_next/static/chunks/<chunk>');
  });
});
