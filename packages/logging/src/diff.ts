import { DEFAULT_MAX_PAYLOAD_BYTES } from './constants';
import { sanitizePayload } from './sanitizer';
import type { LogDiff, SanitizeOptions } from './types';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function setSafeProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  if (UNSAFE_KEYS.has(key)) {
    return;
  }
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }

  if (a === null || b === null || typeof a !== typeof b) {
    return false;
  }

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => isDeepEqual(item, b.at(index)));
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    return keysA.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        isDeepEqual(Reflect.get(a, key), Reflect.get(b, key))
    );
  }

  return false;
}

function diffRecords(
  before: Record<string, unknown>,
  after: Record<string, unknown>
): LogDiff | null {
  const diffBefore: Record<string, unknown> = {};
  const diffAfter: Record<string, unknown> = {};

  const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);

  for (const key of allKeys) {
    if (UNSAFE_KEYS.has(key)) {
      continue;
    }

    const inBefore = Object.prototype.hasOwnProperty.call(before, key);
    const inAfter = Object.prototype.hasOwnProperty.call(after, key);
    const bVal = inBefore ? Reflect.get(before, key) : undefined;
    const aVal = inAfter ? Reflect.get(after, key) : undefined;

    if (inBefore && inAfter) {
      if (isDeepEqual(bVal, aVal)) {
        continue;
      }

      if (isPlainObject(bVal) && isPlainObject(aVal)) {
        const nested = diffRecords(bVal, aVal);
        if (nested) {
          setSafeProperty(diffBefore, key, nested.before);
          setSafeProperty(diffAfter, key, nested.after);
        }
        continue;
      }

      setSafeProperty(diffBefore, key, bVal);
      setSafeProperty(diffAfter, key, aVal);
    } else if (inBefore && bVal !== undefined) {
      setSafeProperty(diffBefore, key, bVal);
    } else if (inAfter && aVal !== undefined) {
      setSafeProperty(diffAfter, key, aVal);
    }
  }

  if (Object.keys(diffBefore).length === 0 && Object.keys(diffAfter).length === 0) {
    return null;
  }

  return { before: diffBefore, after: diffAfter };
}

function toRecord(value: unknown): Record<string, unknown> {
  return isPlainObject(value) ? value : {};
}

export function computeDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  options?: SanitizeOptions
): LogDiff | null {
  if (!before && !after) {
    return null;
  }

  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const sanitizeOpts: SanitizeOptions = {
    redactUuids: options?.redactUuids ?? false,
    redactEmails: options?.redactEmails ?? true,
    maxBytes: Number.MAX_SAFE_INTEGER,
  };

  const sanitizedBefore = before ? toRecord(sanitizePayload(before, sanitizeOpts)) : {};
  const sanitizedAfter = after ? toRecord(sanitizePayload(after, sanitizeOpts)) : {};

  const diff = diffRecords(sanitizedBefore, sanitizedAfter);
  if (!diff) {
    return null;
  }

  const totalBytes = Buffer.byteLength(JSON.stringify(diff), 'utf8');
  if (totalBytes <= maxBytes) {
    return diff;
  }

  const wrapperOverhead = Buffer.byteLength('{"before":,"after":}', 'utf8');
  const halfBudget = Math.max(2, Math.floor((maxBytes - wrapperOverhead) / 2));
  const boundedBefore = sanitizePayload(diff.before, {
    ...sanitizeOpts,
    maxBytes: halfBudget,
  });
  const boundedAfter = sanitizePayload(diff.after, {
    ...sanitizeOpts,
    maxBytes: halfBudget,
  });

  const bounded: LogDiff = {
    before: isPlainObject(boundedBefore) ? boundedBefore : { value: boundedBefore },
    after: isPlainObject(boundedAfter) ? boundedAfter : { value: boundedAfter },
  };

  if (Buffer.byteLength(JSON.stringify(bounded), 'utf8') <= maxBytes) {
    return bounded;
  }

  const truncatedMarker: LogDiff = {
    before: { _truncated: true },
    after: { _truncated: true },
  };
  if (Buffer.byteLength(JSON.stringify(truncatedMarker), 'utf8') <= maxBytes) {
    return truncatedMarker;
  }

  const emptyDiff: LogDiff = {
    before: {},
    after: {},
  };
  if (Buffer.byteLength(JSON.stringify(emptyDiff), 'utf8') <= maxBytes) {
    return emptyDiff;
  }

  return null;
}
