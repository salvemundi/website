import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

const CORRELATION_ID_REGEX = /^[a-zA-Z0-9._:-]{1,128}$/;

const correlationStorage = new AsyncLocalStorage<string>();

export function isValidCorrelationId(value: string): boolean {
  return CORRELATION_ID_REGEX.test(value);
}

export function sanitizeCorrelationId(
  raw: string | readonly string[] | null | undefined
): string | undefined {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return isValidCorrelationId(trimmed) ? trimmed : undefined;
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (isValidCorrelationId(trimmed)) {
          return trimmed;
        }
      }
    }
  }
  return undefined;
}

export function resolveCorrelationId(
  raw?: string | readonly string[] | null
): string {
  return sanitizeCorrelationId(raw) ?? crypto.randomUUID();
}

export function getCorrelationId(): string | undefined {
  return correlationStorage.getStore();
}

export function runWithCorrelationId<T>(
  correlationId: string | readonly string[] | null | undefined,
  fn: () => T
): T {
  const resolved = resolveCorrelationId(correlationId);
  return correlationStorage.run(resolved, fn);
}

export function withCorrelationHeader(
  headers?: Record<string, string>
): Record<string, string> {
  const existingEntry = headers
    ? Object.entries(headers).find(
        ([key]) => key.toLowerCase() === CORRELATION_ID_HEADER
      )
    : undefined;
  const correlationId =
    sanitizeCorrelationId(existingEntry?.[1]) ??
    getCorrelationId() ??
    crypto.randomUUID();
  return {
    ...(headers ?? {}),
    'x-correlation-id': correlationId,
  };
}
