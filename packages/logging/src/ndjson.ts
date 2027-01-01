import { getCorrelationId, sanitizeCorrelationId } from './correlation';
import { redactString, sanitizePayload } from './sanitizer';

export type NdjsonLogLevel = 'info' | 'warn' | 'error';

export interface NdjsonLogInput {
  service: string;
  level: NdjsonLogLevel;
  msg: string;
  meta?: unknown;
  correlationId?: string | null;
  maxMetaBytes?: number;
}

export interface NdjsonLogRecord {
  ts: string;
  level: NdjsonLogLevel;
  service: string;
  correlationId?: string;
  msg: string;
  meta?: unknown;
}

export function formatNdjsonLogLine(input: NdjsonLogInput): string {
  const safeMsg = redactString(input.msg, { redactUuids: false });
  const correlationId =
    sanitizeCorrelationId(input.correlationId) ?? getCorrelationId();
  const safeMeta =
    input.meta !== undefined
      ? sanitizePayload(input.meta, {
          maxBytes: input.maxMetaBytes ?? 4096,
          redactUuids: false,
        })
      : undefined;

  const record: NdjsonLogRecord = {
    ts: new Date().toISOString(),
    level: input.level,
    service: input.service,
    ...(correlationId ? { correlationId } : {}),
    msg: safeMsg,
    ...(safeMeta !== undefined ? { meta: safeMeta } : {}),
  };

  return JSON.stringify(record);
}

export function writeNdjsonLog(input: NdjsonLogInput): void {
  const line = `${formatNdjsonLogLine(input)}\n`;
  if (input.level === 'info') {
    process.stdout.write(line);
  } else {
    process.stderr.write(line);
  }
}
