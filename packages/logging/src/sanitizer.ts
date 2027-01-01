import { DEFAULT_MAX_PAYLOAD_BYTES } from './constants';
import type { RedactStringOptions, SanitizeOptions } from './types';

const SENSITIVE_KEYS = [
  'password',
  'token',
  'session',
  'secret',
  'iban',
  'bsn',
  'cookie',
  'authorization',
  'api_key',
  'apikey',
  'private_key',
  'client_secret',
  'passphrase',
  'credential',
  'date_of_birth',
  'dateofbirth',
  'geboortedatum',
  'phone',
  'telefoon',
] as const;

const EMAIL_KEYS = new Set([
  'email',
  'emailadres',
  'e_mail',
  'participant_email',
  'user_email',
]);

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const DB_CONN_REGEX =
  /(?:postgres|postgresql|redis|mysql|mongodb\+srv|mongodb):\/\/[^\s@/]+@[^\s]+/gi;
const INTERNAL_URL_REGEX =
  /https?:\/\/(?:localhost|127\.0\.0\.1|v7-core-db|v7-core-redis|finance-service|azure-management-service|azure-sync-service|mail-service|mcp-service|mobile-notification-service|monitoring-service|directus)\b[^\s]*/gi;
const SENSITIVE_QUERY_PARAM_REGEX =
  /([?&](?:token|t|secret|access_token|code|key|signature)=)[^&#\s"'<>]+/gi;
const JWT_REGEX =
  /(?<![a-zA-Z0-9\-_])ey[a-zA-Z0-9\-_]+={0,2}\.ey[a-zA-Z0-9\-_]+={0,2}\.[a-zA-Z0-9\-_+/=]*/g;
const BEARER_REGEX = /bearer\s+[a-zA-Z0-9\-._~+/]+=*/gi;
const IBAN_REGEX = /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/gi;
const EMAIL_REGEX = /(?<![a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

const TRUNCATION_SUFFIX = '...[TRUNCATED]';

export function redactString(value: string, options?: RedactStringOptions): string {
  let result = value;

  if (result.includes('://')) {
    if (result.includes('@')) {
      result = result.replace(DB_CONN_REGEX, '[REDACTED_CONNECTION_STRING]');
    }
    result = result.replace(INTERNAL_URL_REGEX, '[REDACTED_INTERNAL_URL]');
  }

  if (result.includes('?') && result.includes('=')) {
    result = result.replace(SENSITIVE_QUERY_PARAM_REGEX, '$1[REDACTED]');
  }

  if (result.includes('.ey')) {
    result = result.replace(JWT_REGEX, '[REDACTED_JWT]');
  }

  if (result.length >= 8 && /bearer\s/i.test(result)) {
    result = result.replace(BEARER_REGEX, '[REDACTED_BEARER]');
  }

  if (result.length >= 15) {
    result = result.replace(IBAN_REGEX, '[MASKED_IBAN]');
  }

  if (options?.redactEmails !== false && result.includes('@')) {
    result = result.replace(EMAIL_REGEX, '[MASKED_EMAIL]');
  }

  if (options?.redactUuids === true && result.length >= 36 && result.includes('-')) {
    result = result.replace(UUID_REGEX, '[REDACTED_UUID]');
  }

  return result;
}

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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeKeyValue(
  key: string,
  value: unknown,
  options: SanitizeOptions,
  seen: WeakSet<object>
): unknown {
  const lowerKey = key.toLowerCase();

  if (SENSITIVE_KEYS.some((sensitive) => lowerKey.includes(sensitive))) {
    return '[REDACTED]';
  }

  if (EMAIL_KEYS.has(lowerKey) && options.redactEmails !== false) {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'string') {
      return value.length === 0 ? '' : '[MASKED_EMAIL]';
    }
    if (typeof value !== 'object') {
      return '[MASKED_EMAIL]';
    }
  }

  return sanitizeValue(value, options, seen);
}

function isErrorLike(value: unknown): value is Error {
  if (value instanceof Error) {
    return true;
  }
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (Object.prototype.toString.call(value) === '[object Error]') {
    return true;
  }
  const candidate = value as { name?: unknown; message?: unknown; stack?: unknown };
  return (
    typeof candidate.name === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.stack === 'string'
  );
}

function sanitizeValue(
  value: unknown,
  options: SanitizeOptions,
  seen: WeakSet<object>
): unknown {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'string') {
    return redactString(value, options);
  }

  if (typeof value === 'symbol' || typeof value === 'function') {
    return `[${typeof value}]`;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (value instanceof RegExp) {
    return redactString(value.toString(), options);
  }

  if (typeof value !== 'object') {
    return null;
  }

  if (seen.has(value)) {
    return '[CIRCULAR]';
  }

  seen.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeValue(item, options, seen));
    }

    if (value instanceof Set) {
      return Array.from(value).map((item) => sanitizeValue(item, options, seen));
    }

    if (value instanceof Map) {
      const mapped: Record<string, unknown> = {};
      for (const [rawKey, entryValue] of value.entries()) {
        const key = String(rawKey);
        setSafeProperty(mapped, key, sanitizeKeyValue(key, entryValue, options, seen));
      }
      return mapped;
    }

    if (isErrorLike(value)) {
      const sanitizedError: Record<string, unknown> = {};
      const errMessage = typeof value.message === 'string' ? value.message : '';
      setSafeProperty(sanitizedError, 'name', value.name);
      setSafeProperty(sanitizedError, 'message', redactString(errMessage, options));
      if (value.stack) {
        setSafeProperty(sanitizedError, 'stack', redactString(value.stack, options));
      }
      if ('cause' in value && value.cause !== undefined) {
        setSafeProperty(sanitizedError, 'cause', sanitizeValue(value.cause, options, seen));
      }
      for (const [key, propValue] of Object.entries(value)) {
        setSafeProperty(sanitizedError, key, sanitizeKeyValue(key, propValue, options, seen));
      }
      return sanitizedError;
    }

    const sanitizedObj: Record<string, unknown> = {};
    for (const [key, propValue] of Object.entries(value)) {
      setSafeProperty(sanitizedObj, key, sanitizeKeyValue(key, propValue, options, seen));
    }
    return sanitizedObj;
  } finally {
    seen.delete(value);
  }
}

function serializedByteLength(value: unknown): number {
  if (value === undefined) {
    return 0;
  }
  const serialized = JSON.stringify(value);
  return new TextEncoder().encode(serialized).byteLength;
}

function stripTrailingHighSurrogate(value: string): string {
  if (value.length > 0) {
    const lastCode = value.charCodeAt(value.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      return value.slice(0, -1);
    }
  }
  return value;
}

function truncateStringToJsonBytes(input: string, maxBytes: number, suffix: string): string {
  if (maxBytes <= 0) {
    return '';
  }

  const fullWithSuffix = `${input}${suffix}`;
  if (serializedByteLength(fullWithSuffix) <= maxBytes) {
    return fullWithSuffix;
  }

  if (serializedByteLength(suffix) > maxBytes) {
    let low = 0;
    let high = suffix.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const candidate = stripTrailingHighSurrogate(suffix.slice(0, mid));
      if (serializedByteLength(candidate) <= maxBytes) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return stripTrailingHighSurrogate(suffix.slice(0, low));
  }

  let low = 0;
  let high = input.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const prefix = stripTrailingHighSurrogate(input.slice(0, mid));
    if (serializedByteLength(`${prefix}${suffix}`) <= maxBytes) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  const finalPrefix = stripTrailingHighSurrogate(input.slice(0, low));
  return `${finalPrefix}${suffix}`;
}

function enforceByteLimit(value: unknown, maxBytes: number): unknown {
  if (value === undefined || !Number.isFinite(maxBytes) || maxBytes < 0) {
    return value;
  }

  const serialized = JSON.stringify(value);
  const originalBytes = new TextEncoder().encode(serialized).byteLength;
  if (originalBytes <= maxBytes) {
    return value;
  }

  if (typeof value === 'string') {
    return truncateStringToJsonBytes(value, maxBytes, TRUNCATION_SUFFIX);
  }

  if (Array.isArray(value)) {
    const trimmed: unknown[] = [];
    for (const item of value) {
      const candidate = [...trimmed, item, '[TRUNCATED]'];
      if (serializedByteLength(candidate) <= maxBytes) {
        trimmed.push(item);
      } else {
        break;
      }
    }
    const withMarker = [...trimmed, '[TRUNCATED]'];
    if (serializedByteLength(withMarker) <= maxBytes) {
      return withMarker;
    }
    if (serializedByteLength(['[TRUNCATED]']) <= maxBytes) {
      return ['[TRUNCATED]'];
    }
    return truncateStringToJsonBytes('[TRUNCATED]', maxBytes, '');
  }

  if (isPlainRecord(value)) {
    const candidate: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      setSafeProperty(candidate, k, v);
    }
    setSafeProperty(candidate, '_truncated', true);
    setSafeProperty(candidate, '_originalBytes', originalBytes);

    // First trim large string fields iteratively
    const stringEntries = Object.entries(candidate)
      .filter(([k, v]) => k !== '_truncated' && k !== '_originalBytes' && typeof v === 'string')
      .sort((a, b) => String(b[1]).length - String(a[1]).length);

    for (const [key, rawVal] of stringEntries) {
      if (serializedByteLength(candidate) <= maxBytes) {
        return candidate;
      }
      const strVal = String(rawVal);
      if (strVal.length > 128) {
        const trimmedPrefix = stripTrailingHighSurrogate(strVal.slice(0, 96));
        setSafeProperty(candidate, key, `${trimmedPrefix}${TRUNCATION_SUFFIX}`);
      }
    }

    if (serializedByteLength(candidate) <= maxBytes) {
      return candidate;
    }

    // Drop largest non-marker keys until within budget
    const removableEntries = Object.entries(candidate)
      .filter(([k]) => k !== '_truncated' && k !== '_originalBytes')
      .sort((a, b) => serializedByteLength(b[1]) - serializedByteLength(a[1]));

    for (const [key] of removableEntries) {
      Reflect.deleteProperty(candidate, key);
      if (serializedByteLength(candidate) <= maxBytes) {
        return candidate;
      }
    }

    const previewBudget = Math.max(0, maxBytes - serializedByteLength({ _truncated: true, _originalBytes: originalBytes, preview: '' }));
    const withPreview: Record<string, unknown> = {
      _truncated: true,
      _originalBytes: originalBytes,
      preview: truncateStringToJsonBytes(serialized, previewBudget, TRUNCATION_SUFFIX),
    };
    if (serializedByteLength(withPreview) <= maxBytes) {
      return withPreview;
    }

    const minimalMarker = { _truncated: true, _originalBytes: originalBytes };
    if (serializedByteLength(minimalMarker) <= maxBytes) {
      return minimalMarker;
    }

    const tinyMarker = { _truncated: true };
    if (serializedByteLength(tinyMarker) <= maxBytes) {
      return tinyMarker;
    }

    return truncateStringToJsonBytes(TRUNCATION_SUFFIX, maxBytes, '');
  }

  return truncateStringToJsonBytes(serialized, maxBytes, TRUNCATION_SUFFIX);
}

export function sanitizePayload(value: unknown, options?: SanitizeOptions): unknown {
  try {
    const resolvedOptions: SanitizeOptions = {
      maxBytes: options?.maxBytes ?? DEFAULT_MAX_PAYLOAD_BYTES,
      redactUuids: options?.redactUuids ?? false,
      redactEmails: options?.redactEmails ?? true,
    };

    const sanitized = sanitizeValue(value, resolvedOptions, new WeakSet<object>());
    const maxBytes = resolvedOptions.maxBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    return enforceByteLimit(sanitized, maxBytes);
  } catch {
    return { _sanitizationError: true };
  }
}
