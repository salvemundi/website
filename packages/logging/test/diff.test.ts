import { describe, expect, it } from 'bun:test';
import { computeDiff } from '../src/index';

describe('computeDiff', () => {
  it('returns null when inputs are null, undefined, empty, or deeply equal regardless of key order', () => {
    expect(computeDiff(null, null)).toBeNull();
    expect(computeDiff(undefined, undefined)).toBeNull();
    expect(computeDiff({}, {})).toBeNull();
    expect(
      computeDiff(
        { a: 1, b: { x: true, y: 'hello' }, tags: ['a', 'b'] },
        { tags: ['a', 'b'], b: { y: 'hello', x: true }, a: 1 }
      )
    ).toBeNull();
  });

  it('extracts minimal before/after for changed, added, removed, and nested fields', () => {
    const diff = computeDiff(
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Oude ALV',
        unchanged: 'same',
        removedField: 'gone',
        settings: { maxParticipants: 50, visible: true },
      },
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Nieuwe ALV',
        unchanged: 'same',
        addedField: 'new',
        settings: { maxParticipants: 75, visible: true },
      }
    );

    expect(diff).toEqual({
      before: {
        title: 'Oude ALV',
        removedField: 'gone',
        settings: { maxParticipants: 50 },
      },
      after: {
        title: 'Nieuwe ALV',
        addedField: 'new',
        settings: { maxParticipants: 75 },
      },
    });
  });

  it('sanitizes sensitive fields, masks emails, preserves entity UUIDs, and enforces byte budget', () => {
    const diff = computeDiff(
      {
        memberId: '550e8400-e29b-41d4-a716-446655440000',
        email: 'oud@salvemundi.nl',
        password: 'old-password',
        note: 'a',
      },
      {
        memberId: '550e8400-e29b-41d4-a716-446655440000',
        email: 'nieuw@salvemundi.nl',
        password: 'new-password',
        note: 'b',
      }
    );

    // password & email sanitize identically on both sides, leaving only actual safe changes
    expect(diff).toEqual({
      before: { note: 'a' },
      after: { note: 'b' },
    });

    const largeDiff = computeDiff(
      { bio: 'a'.repeat(500) },
      { bio: 'b'.repeat(500) },
      { maxBytes: 256 }
    );
    expect(largeDiff).not.toBeNull();
    expect(Buffer.byteLength(JSON.stringify(largeDiff), 'utf8')).toBeLessThanOrEqual(256);

    const tightDiff = computeDiff(
      { bio: 'a'.repeat(200) },
      { bio: 'b'.repeat(200) },
      { maxBytes: 80 }
    );
    expect(tightDiff).not.toBeNull();
    expect(Buffer.byteLength(JSON.stringify(tightDiff), 'utf8')).toBeLessThanOrEqual(80);

    for (const budget of [32, 48]) {
      const veryTightDiff = computeDiff(
        { big: 'a'.repeat(500), x: 1 },
        { big: 'b'.repeat(500), x: 2 },
        { maxBytes: budget }
      );
      expect(veryTightDiff).toEqual({ before: {}, after: {} });
      expect(Buffer.byteLength(JSON.stringify(veryTightDiff), 'utf8')).toBeLessThanOrEqual(budget);
    }

    const tinyDiff = computeDiff(
      { big: 'a'.repeat(500) },
      { big: 'b'.repeat(500) },
      { maxBytes: 16 }
    );
    expect(tinyDiff).toBeNull();
  });

  it('handles Date, BigInt, and circular objects safely without throwing', () => {
    const circularBefore: Record<string, unknown> = { count: 1n };
    circularBefore.self = circularBefore;
    const circularAfter: Record<string, unknown> = { count: 2n, at: new Date('2026-06-01T10:00:00Z') };
    circularAfter.self = circularAfter;

    const diff = computeDiff(circularBefore, circularAfter);
    expect(diff).toEqual({
      before: { count: '1' },
      after: { count: '2', at: '2026-06-01T10:00:00.000Z' },
    });
  });
});
