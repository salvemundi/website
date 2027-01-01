import { describe, expect, it } from 'bun:test';
import { DEFAULT_MAX_PAYLOAD_BYTES, redactString, sanitizePayload } from '../src/index';

describe('redactString', () => {
  it('redacts database connection strings, internal URLs, JWTs, bearer tokens, IBANs, and emails', () => {
    const input = [
      'db=postgresql://admin:supersecret@internal-postgres:5432/salvemundi',
      'redis=redis://default:pass123@127.0.0.1:6379/0',
      'url=http://directus:8055/items/members?token=abc',
      'local=https://localhost:3000/api/auth',
      'jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturePart123',
      'auth=Bearer my-secret-token-value==',
      'iban=NL91ABNA0417164300',
      'email=bestuur@salvemundi.nl',
    ].join(' ');

    const redacted = redactString(input);

    expect(redacted).not.toContain('supersecret');
    expect(redacted).not.toContain('pass123');
    expect(redacted).not.toContain('http://directus:8055');
    expect(redacted).not.toContain('https://localhost:3000');
    expect(redacted).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(redacted).not.toContain('my-secret-token-value');
    expect(redacted).not.toContain('NL91ABNA0417164300');
    expect(redacted).not.toContain('bestuur@salvemundi.nl');

    expect(redacted).toContain('[REDACTED_CONNECTION_STRING]');
    expect(redacted).toContain('[REDACTED_INTERNAL_URL]');
    expect(redacted).toContain('[REDACTED_JWT]');
    expect(redacted).toContain('[REDACTED_BEARER]');
    expect(redacted).toContain('[MASKED_IBAN]');
    expect(redacted).toContain('[MASKED_EMAIL]');
  });

  it('preserves UUIDs by default and redacts them only when redactUuids is true', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(redactString(`member=${uuid}`)).toBe(`member=${uuid}`);
    expect(redactString(`member=${uuid}`, { redactUuids: true })).toBe(
      'member=[REDACTED_UUID]'
    );
  });

  it('allows disabling email redaction when redactEmails is false', () => {
    expect(redactString('mail: test@salvemundi.nl', { redactEmails: false })).toBe(
      'mail: test@salvemundi.nl'
    );
  });

  it('redacts sensitive URL query parameters and additional internal service URLs', () => {
    const url = 'https://salvemundi.nl/activiteiten/bevestiging?id=42&t=secret-access-token&signature=sig123';
    const redacted = redactString(url);
    expect(redacted).toBe('https://salvemundi.nl/activiteiten/bevestiging?id=42&t=[REDACTED]&signature=[REDACTED]');
    expect(redacted).not.toContain('secret-access-token');
    expect(redacted).not.toContain('sig123');

    const oauthUrl = 'https://salvemundi.nl/oauth/callback?code=entra-code-123&token=tok1&access_token=at2&secret=s3&key=k4';
    const redactedOauth = redactString(oauthUrl);
    expect(redactedOauth).not.toContain('entra-code-123');
    expect(redactedOauth).not.toContain('tok1');
    expect(redactedOauth).not.toContain('at2');
    expect(redactedOauth).not.toContain('s3');
    expect(redactedOauth).not.toContain('k4');

    expect(redactString('http://mcp-service:3005/mcp')).toBe('[REDACTED_INTERNAL_URL]');
    expect(redactString('http://monitoring-service:3006/status')).toBe('[REDACTED_INTERNAL_URL]');
    expect(redactString('http://v7-core-redis:6379')).toBe('[REDACTED_INTERNAL_URL]');
  });

  it('masks lowercase IBANs case-insensitively', () => {
    expect(redactString('iban=nl91abna0417164300')).toBe('iban=[MASKED_IBAN]');
  });

  it('handles 50 KB adversarial ReDoS strings in linear time (< 100ms)', () => {
    const vectors = [
      'a'.repeat(50_000),
      'ey'.repeat(25_000),
      `${'a'.repeat(50_000)}@`,
      'bearer '.repeat(10_000),
      `${'ey='.repeat(15_000)}.ey`,
      `${'postgres://'.repeat(4_000)}@ `,
    ];

    const start = performance.now();
    for (const vector of vectors) {
      expect(typeof redactString(vector)).toBe('string');
      expect(sanitizePayload({ data: vector })).toBeDefined();
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(100);
  });
});

describe('sanitizePayload', () => {
  it('redacts sensitive keys case-insensitively while preserving entity UUIDs', () => {
    const memberId = '550e8400-e29b-41d4-a716-446655440000';
    const result = sanitizePayload({
      member_id: memberId,
      PASSWORD: 'my-password',
      clientSecret: 'secret-value',
      api_key: 'key-123',
      authorization: 'Bearer abc',
      cookie: 'sid=xyz',
      iban: 'NL91ABNA0417164300',
      bsn: '123456789',
      email: 'lid@salvemundi.nl',
      emptyEmail: '',
    }) as Record<string, unknown>;

    expect(result.member_id).toBe(memberId);
    expect(result.PASSWORD).toBe('[REDACTED]');
    expect(result.clientSecret).toBe('[REDACTED]');
    expect(result.api_key).toBe('[REDACTED]');
    expect(result.authorization).toBe('[REDACTED]');
    expect(result.cookie).toBe('[REDACTED]');
    expect(result.iban).toBe('[REDACTED]');
    expect(result.bsn).toBe('[REDACTED]');
    expect(result.email).toBe('[MASKED_EMAIL]');
    expect(result.emptyEmail).toBe('');
  });

  it('redacts DOB and phone PII keys and URL tokens in objects while preserving error.name and non-PII names', () => {
    const err = new TypeError('Failed');
    const result = sanitizePayload({
      dateOfBirth: '2001-05-12',
      date_of_birth: '2001-05-12',
      geboortedatum: '12-05-2001',
      phoneNumber: '+31612345678',
      phone_number: '0612345678',
      telefoon: '0612345678',
      telefoonnummer: '0612345678',
      confirmationUrl: 'https://salvemundi.nl/reis/bevestiging?id=9&t=abc-secret-token',
      name: 'ICT Commissie',
      eventName: 'Kroegentocht',
      productName: 'Hoodie',
      err,
    }) as Record<string, unknown>;

    expect(result.dateOfBirth).toBe('[REDACTED]');
    expect(result.date_of_birth).toBe('[REDACTED]');
    expect(result.geboortedatum).toBe('[REDACTED]');
    expect(result.phoneNumber).toBe('[REDACTED]');
    expect(result.phone_number).toBe('[REDACTED]');
    expect(result.telefoon).toBe('[REDACTED]');
    expect(result.telefoonnummer).toBe('[REDACTED]');
    expect(result.confirmationUrl).toBe('https://salvemundi.nl/reis/bevestiging?id=9&t=[REDACTED]');
    expect(result.name).toBe('ICT Commissie');
    expect(result.eventName).toBe('Kroegentocht');
    expect(result.productName).toBe('Hoodie');
    expect((result.err as Record<string, unknown>).name).toBe('TypeError');
  });

  it('handles Error instances (with cause), circular references, shared DAG refs, BigInt, Date, NaN/Infinity, Map/Set, and prototype keys', () => {
    const shared = { ok: true };
    const circular: Record<string, unknown> = { name: 'node', sharedA: shared, sharedB: shared };
    circular.self = circular;

    const rootCause = new Error('Root failure for user@salvemundi.nl');
    const err = new Error('Top failure with Bearer secret123', { cause: rootCause });
    Object.assign(err, { statusCode: 502 });

    const payloadWithProto = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":"bad","safe":"ok"}'
    ) as Record<string, unknown>;

    const result = sanitizePayload({
      circular,
      err,
      big: 9007199254740993n,
      validDate: new Date('2026-01-15T12:00:00.000Z'),
      invalidDate: new Date('invalid'),
      nanVal: Number.NaN,
      infVal: Number.POSITIVE_INFINITY,
      negInfVal: Number.NEGATIVE_INFINITY,
      setVal: new Set(['a@b.nl', 42]),
      mapVal: new Map<string, unknown>([
        ['password', 'secret'],
        ['count', 3],
      ]),
      proto: payloadWithProto,
    }) as Record<string, unknown>;

    const resCircular = result.circular as Record<string, unknown>;
    expect(resCircular.self).toBe('[CIRCULAR]');
    expect(resCircular.sharedA).toEqual({ ok: true });
    expect(resCircular.sharedB).toEqual({ ok: true });

    const resErr = result.err as Record<string, unknown>;
    expect(resErr.name).toBe('Error');
    expect(resErr.message).toBe('Top failure with [REDACTED_BEARER]');
    expect(resErr.statusCode).toBe(502);
    expect((resErr.cause as Record<string, unknown>).message).toBe(
      'Root failure for [MASKED_EMAIL]'
    );

    expect(result.big).toBe('9007199254740993');
    expect(result.validDate).toBe('2026-01-15T12:00:00.000Z');
    expect(result.invalidDate).toBeNull();
    expect(result.nanVal).toBeNull();
    expect(result.infVal).toBeNull();
    expect(result.negInfVal).toBeNull();
    expect(result.setVal).toEqual(['[MASKED_EMAIL]', 42]);
    expect(result.mapVal).toEqual({ password: '[REDACTED]', count: 3 });

    const resProto = result.proto as Record<string, unknown>;
    expect(resProto.safe).toBe('ok');
    expect(Object.prototype.hasOwnProperty.call(resProto, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(resProto, 'constructor')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('enforces maxBytes ceiling deterministically with truncation marker for objects, arrays, and multi-byte strings', () => {
    const largeObj = {
      keep: 'small',
      stack: 'x'.repeat(20_000),
      extra: 'y'.repeat(10_000),
    };
    const outDefault = sanitizePayload(largeObj) as Record<string, unknown>;
    expect(outDefault._truncated).toBe(true);
    expect(typeof outDefault._originalBytes).toBe('number');
    expect(Buffer.byteLength(JSON.stringify(outDefault), 'utf8')).toBeLessThanOrEqual(
      DEFAULT_MAX_PAYLOAD_BYTES
    );

    const outSmall = sanitizePayload(largeObj, { maxBytes: 256 }) as Record<string, unknown>;
    expect(outSmall._truncated).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(outSmall), 'utf8')).toBeLessThanOrEqual(256);

    const outUnicodeStr = sanitizePayload('🚀'.repeat(200), { maxBytes: 80 }) as string;
    expect(outUnicodeStr).toContain('[TRUNCATED]');
    expect(Buffer.byteLength(JSON.stringify(outUnicodeStr), 'utf8')).toBeLessThanOrEqual(80);

    const outArr = sanitizePayload(
      Array.from({ length: 100 }, (_, i) => `item-${i}-${'a'.repeat(20)}`),
      { maxBytes: 180 }
    );
    expect(Buffer.byteLength(JSON.stringify(outArr), 'utf8')).toBeLessThanOrEqual(180);

    const outSplitSurrogate = sanitizePayload(
      { splitTest: `${'a'.repeat(95)}🚀${'b'.repeat(100)}` },
      { maxBytes: 180 }
    ) as Record<string, unknown>;
    expect(outSplitSurrogate._truncated).toBe(true);
    expect(typeof outSplitSurrogate.splitTest).toBe('string');
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(String(outSplitSurrogate.splitTest))).toBe(
      false
    );
    expect(Buffer.byteLength(JSON.stringify(outSplitSurrogate), 'utf8')).toBeLessThanOrEqual(180);
  });

  it('works without globalThis.Buffer (browser environment) and enforces byte limits via TextEncoder', () => {
    const originalBuffer = globalThis.Buffer;
    const encoder = new TextEncoder();

    (globalThis as { Buffer?: unknown }).Buffer = undefined;
    try {
      expect(typeof globalThis.Buffer).toBe('undefined');

      const outObj = sanitizePayload(
        {
          email: 'lid@salvemundi.nl',
          password: 'super-secret-password',
          blob: '🚀'.repeat(300),
        },
        { maxBytes: 256 }
      ) as Record<string, unknown>;

      expect(outObj._sanitizationError).toBeUndefined();
      expect(outObj._truncated).toBe(true);
      expect(outObj.email).toBe('[MASKED_EMAIL]');
      expect(outObj.password).toBe('[REDACTED]');
      expect(encoder.encode(JSON.stringify(outObj)).byteLength).toBeLessThanOrEqual(256);

      const outStr = sanitizePayload('🚀'.repeat(200), { maxBytes: 80 });
      expect(typeof outStr).toBe('string');
      expect(String(outStr)).toContain('[TRUNCATED]');
      expect(encoder.encode(JSON.stringify(outStr)).byteLength).toBeLessThanOrEqual(80);

      const outArr = sanitizePayload(
        Array.from({ length: 50 }, (_, i) => `item-${i}-${'x'.repeat(20)}`),
        { maxBytes: 180 }
      );
      expect(Array.isArray(outArr)).toBe(true);
      expect(encoder.encode(JSON.stringify(outArr)).byteLength).toBeLessThanOrEqual(180);
    } finally {
      globalThis.Buffer = originalBuffer;
    }
  });
});
