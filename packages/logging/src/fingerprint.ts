import { createHash } from 'node:crypto';
import type { FingerprintInput } from './types';

const ISO_DATETIME_CORE_REGEX = /\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}:\d{2}/gi;
const ISO_TS_FRACTION_REGEX = /<ts>\.\d+/g;
const ISO_TS_TZ_REGEX = /<ts>(?:z|[+-]\d{2}:\d{2}|[+-]\d{4})\b/gi;
const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}\b/g;
const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL_REGEX = /(?<![a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const NEXT_STATIC_CHUNK_REGEX = /\/_next\/static\/chunks\/[a-z0-9/_-]+\.(?:js|mjs|css)\b/g;
const MOLLIE_PAYMENT_REGEX = /\btr_[a-z0-9]+\b/gi;
const LONG_HEX_REGEX = /\b[0-9a-f]{24,}\b/gi;
const DECIMAL_REGEX = /\b\d+\.\d+/g;
const INTEGER_REGEX = /\b\d+\b/g;

export function normalizeFingerprintMessage(message?: string | null): string {
  if (!message) {
    return '';
  }

  return message
    .trim()
    .toLowerCase()
    .replace(ISO_DATETIME_CORE_REGEX, '<ts>')
    .replace(ISO_TS_FRACTION_REGEX, '<ts>')
    .replace(ISO_TS_TZ_REGEX, '<ts>')
    .replace(ISO_DATE_REGEX, '<ts>')
    .replace(UUID_REGEX, '<uuid>')
    .replace(EMAIL_REGEX, '<email>')
    .replace(NEXT_STATIC_CHUNK_REGEX, '/_next/static/chunks/<chunk>')
    .replace(MOLLIE_PAYMENT_REGEX, '<payment_id>')
    .replace(LONG_HEX_REGEX, '<hex>')
    .replace(DECIMAL_REGEX, '<num>')
    .replace(INTEGER_REGEX, '<num>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildFingerprint(input: FingerprintInput): string {
  const normalizedMessage = normalizeFingerprintMessage(input.message);
  const canonical = [
    input.action,
    input.domain ?? '',
    input.resourceType ?? '',
    input.resourceId ?? '',
    normalizedMessage,
  ].join('|');

  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
