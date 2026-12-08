import { system_logs } from '@salvemundi/db/schema';
import { DEFAULT_MAX_PAYLOAD_BYTES, normalizeLogEnvironment } from './constants';
import { computeDiff } from './diff';
import { buildFingerprint } from './fingerprint';
import { getEventDefinition, normalizeLegacyStatus } from './registry';
import { redactString, sanitizePayload } from './sanitizer';
import type {
  DatabaseClient,
  LogActionInput,
  LogDiff,
  LogEventInput,
  LogOutcome,
  LogSeverity,
  LogStream,
  ServiceLogger,
  ServiceLoggerDefaults,
} from './types';

function writeStderr(context: string, err: unknown): void {
  const sanitized = sanitizePayload(err, { maxBytes: 2048, redactUuids: false });
  const line = `[salvemundi/logging] ${context}: ${JSON.stringify(sanitized)}\n`;
  process.stderr.write(line);
}

function writeStdout(message: string): void {
  process.stdout.write(`${message}\n`);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncateField(value: string | null | undefined, maxLength: number): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

/**
 * Infers the domain from the dotted action prefix (e.g. 'camera.loan.created' -> 'camera'),
 * falling back to 'systeem' for flat action names.
 */
export function inferDomainFromAction(action: string): string {
  const trimmed = action.trim().toLowerCase();
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0) {
    return 'systeem';
  }
  const prefix = trimmed.slice(0, dotIndex).replace(/[^a-z0-9_-]/g, '');
  return prefix.length > 0 ? prefix.slice(0, 64) : 'systeem';
}

function extractErrorMessage(error: unknown): string | null {
  if (typeof error === 'string') {
    return redactString(error, { redactUuids: false });
  }
  if (error instanceof Error) {
    return redactString(error.message, { redactUuids: false });
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return redactString((error as { message: string }).message, { redactUuids: false });
  }
  return null;
}

async function resolveDatabase(providedDb?: DatabaseClient): Promise<DatabaseClient> {
  if (providedDb) {
    return providedDb;
  }
  const dbModule = await import('@salvemundi/db');
  return dbModule.db;
}

function resolveStatusAndOutcome(
  input: LogEventInput,
  severity: LogSeverity,
  defaultOutcome: LogOutcome
): { status: string; outcome: LogOutcome } {
  const initialOutcome =
    input.outcome ??
    (severity === 'error' || severity === 'critical' ? 'failure' : defaultOutcome);

  const fallbackStatus =
    initialOutcome === 'failure'
      ? 'FAILED'
      : severity === 'warning'
        ? 'WARNING'
        : 'SUCCESS';

  const normalized = normalizeLegacyStatus(input.status ?? fallbackStatus, severity);

  if (input.outcome === 'failure' && !input.status) {
    return { status: 'FAILED', outcome: 'failure' };
  }

  if (input.outcome) {
    return { status: normalized.status, outcome: input.outcome };
  }

  return normalized;
}

function sanitizeDiff(diff: LogDiff | null | undefined): LogDiff | null {
  if (!diff) {
    return null;
  }
  const sanitizedBefore = sanitizePayload(diff.before, {
    maxBytes: Math.floor(DEFAULT_MAX_PAYLOAD_BYTES / 2),
    redactUuids: false,
  });
  const sanitizedAfter = sanitizePayload(diff.after, {
    maxBytes: Math.floor(DEFAULT_MAX_PAYLOAD_BYTES / 2),
    redactUuids: false,
  });
  return {
    before: isPlainRecord(sanitizedBefore) ? sanitizedBefore : {},
    after: isPlainRecord(sanitizedAfter) ? sanitizedAfter : {},
  };
}

export async function logEvent(input: LogEventInput, db?: DatabaseClient): Promise<boolean> {
  try {
    const def = getEventDefinition(input.action);

    const stream: LogStream = input.stream ?? def?.stream ?? 'telemetry';
    const domain = input.domain?.trim() || def?.domain || inferDomainFromAction(input.action);
    const severity: LogSeverity = input.severity ?? def?.defaultSeverity ?? 'info';
    const defaultOutcome: LogOutcome = def?.defaultOutcome ?? 'success';
    const { status, outcome } = resolveStatusAndOutcome(input, severity, defaultOutcome);

    const legacyType =
      truncateField(input.legacyType ?? def?.legacyType ?? input.action, 255) ?? input.action;

    const actorType = input.actorType ?? input.actor?.type ?? null;
    const actorId = truncateField(input.actorId ?? input.actor?.id, 255);
    const actorLabel = truncateField(input.actorLabel ?? input.actor?.label, 255);

    const impersonatedById = truncateField(
      input.impersonatedById ?? input.impersonatedBy?.id,
      255
    );
    const impersonatedByLabel = truncateField(
      input.impersonatedByLabel ?? input.impersonatedBy?.label,
      255
    );

    const resourceType = truncateField(input.resourceType ?? input.resource?.type, 64);
    const resourceId = truncateField(input.resourceId ?? input.resource?.id, 255);
    const resourceLabel = truncateField(input.resourceLabel ?? input.resource?.label, 255);

    const rawMetadata: Record<string, unknown> = {
      ...(input.metadata ?? {}),
    };
    if (input.error !== undefined && !('error' in rawMetadata)) {
      rawMetadata.error = input.error;
    }

    const sanitizedMetaResult =
      Object.keys(rawMetadata).length > 0
        ? sanitizePayload(rawMetadata, {
            maxBytes: DEFAULT_MAX_PAYLOAD_BYTES,
            redactUuids: false,
          })
        : null;
    const metadata = isPlainRecord(sanitizedMetaResult) ? sanitizedMetaResult : null;

    const diff = input.diff
      ? sanitizeDiff(input.diff)
      : computeDiff(input.before, input.after);

    const errorMessage = input.errorMessage ?? input.message ?? extractErrorMessage(input.error);

    const rawSummary =
      input.summary ??
      def?.describe({
        actorLabel,
        resourceLabel,
        resourceId,
        resourceType,
        metadata: metadata ?? undefined,
        errorMessage,
      }) ??
      input.action;
    const summary = redactString(rawSummary, { redactUuids: false });

    const fingerprint =
      truncateField(
        input.fingerprint ??
          buildFingerprint({
            action: input.action,
            domain,
            resourceType,
            resourceId,
            message: errorMessage ?? summary,
          }),
        128
      );

    const environment = normalizeLogEnvironment(process.env.ENV_NAME);
    const legacyPayloadRaw: Record<string, unknown> = {
      ...(metadata ?? {}),
      ...(input.payload ?? {}),
    };
    const sanitizedLegacyPayload =
      Object.keys(legacyPayloadRaw).length > 0
        ? sanitizePayload(legacyPayloadRaw, {
            maxBytes: DEFAULT_MAX_PAYLOAD_BYTES,
            redactUuids: false,
          })
        : null;

    const targetDb = await resolveDatabase(db);
    await targetDb.insert(system_logs).values({
      type: legacyType,
      status,
      payload: sanitizedLegacyPayload,
      environment,
      stream,
      domain,
      action: truncateField(input.action, 128),
      severity,
      outcome,
      actor_type: actorType,
      actor_id: actorId,
      actor_label: actorLabel,
      impersonated_by_id: impersonatedById,
      impersonated_by_label: impersonatedByLabel,
      resource_type: resourceType,
      resource_id: resourceId,
      resource_label: resourceLabel,
      summary,
      fingerprint,
      diff,
      metadata,
    });
    return true;
  } catch (err: unknown) {
    writeStderr(`logEvent(${input.action}) failed`, err);
    return false;
  }
}

export async function logAction(
  input: LogActionInput,
  db?: DatabaseClient
): Promise<void> {
  const isFailure =
    input.outcome === 'failure' ||
    input.severity === 'error' ||
    input.severity === 'critical';

  await logEvent(
    {
      ...input,
      actorType: input.actorType ?? input.actor?.type ?? 'user',
      stream: input.stream ?? (isFailure ? 'alert' : 'audit'),
    },
    db
  );
}

export function createServiceLogger(
  serviceName: string,
  defaults?: ServiceLoggerDefaults,
  db?: DatabaseClient
): ServiceLogger {
  const baseDefaults: ServiceLoggerDefaults = {
    actorType: 'service',
    actorLabel: serviceName,
    ...defaults,
  };

  const emit = async (input: LogEventInput): Promise<void> => {
    await logEvent(
      {
        ...baseDefaults,
        ...input,
        metadata:
          baseDefaults.metadata || input.metadata
            ? { ...(baseDefaults.metadata ?? {}), ...(input.metadata ?? {}) }
            : undefined,
      },
      db
    );
  };

  return {
    logEvent: emit,
    info: async (action, options) => {
      await emit({
        ...options,
        action,
        severity: 'info',
      });
    },
    warn: async (action, options) => {
      await emit({
        ...options,
        action,
        severity: 'warning',
      });
    },
    error: async (action, error, options) => {
      await emit({
        ...options,
        action,
        severity: 'error',
        outcome: options?.outcome ?? 'failure',
        error,
      });
    },
    audit: async (action, options) => {
      await emit({
        ...options,
        action,
        stream: 'audit',
      });
    },
    logInfo: (message, meta) => {
      const safeMessage = redactString(message, { redactUuids: false });
      const safeMeta = meta
        ? ` ${JSON.stringify(sanitizePayload(meta, { maxBytes: 4096, redactUuids: false }))}`
        : '';
      writeStdout(`[${serviceName}] ${safeMessage}${safeMeta}`);
    },
    logWarn: (message, meta) => {
      const safeMessage = redactString(message, { redactUuids: false });
      const safeMeta = meta
        ? ` ${JSON.stringify(sanitizePayload(meta, { maxBytes: 4096, redactUuids: false }))}`
        : '';
      process.stderr.write(`[${serviceName}][WARN] ${safeMessage}${safeMeta}\n`);
    },
    safeConsoleError: (message, error, meta) => {
      const safeMessage = redactString(message, { redactUuids: false });
      const parts: Record<string, unknown> = {};
      if (error !== undefined) {
        parts.error = error;
      }
      if (meta !== undefined) {
        parts.meta = meta;
      }
      const suffix =
        Object.keys(parts).length > 0
          ? ` ${JSON.stringify(sanitizePayload(parts, { maxBytes: 4096, redactUuids: false }))}`
          : '';
      process.stderr.write(`[${serviceName}][ERROR] ${safeMessage}${suffix}\n`);
    },
  };
}
