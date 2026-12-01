import { system_logs } from '@salvemundi/db/schema';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import { RETENTION_DAYS } from './constants';
import { sanitizePayload } from './sanitizer';
import type {
  CleanupExpiredLogsOptions,
  CleanupExpiredLogsResult,
  DatabaseClient,
} from './types';

const MS_PER_DAY = 86_400_000;

function extractDeletedCount(result: unknown): number {
  if (Array.isArray(result)) {
    return result.length;
  }
  if (typeof result === 'object' && result !== null) {
    if ('rowCount' in result && typeof result.rowCount === 'number') {
      return result.rowCount;
    }
    if ('count' in result && typeof result.count === 'number') {
      return result.count;
    }
  }
  return 0;
}

async function deleteMatchingLogs(
  db: DatabaseClient,
  predicate: ReturnType<typeof and>
): Promise<number> {
  const query = db.delete(system_logs).where(predicate) as unknown as {
    returning?: (fields: Record<string, unknown>) => Promise<unknown>;
    then?: PromiseLike<unknown>['then'];
  };

  if (typeof query.returning === 'function') {
    const rows = await query.returning({ id: system_logs.id });
    return extractDeletedCount(rows);
  }

  const res = await (query as PromiseLike<unknown>);
  return extractDeletedCount(res);
}

async function resolveDatabase(providedDb?: DatabaseClient): Promise<DatabaseClient> {
  if (providedDb) {
    return providedDb;
  }
  const dbModule = await import('@salvemundi/db');
  return dbModule.db;
}

function writeRetentionError(err: unknown): void {
  const sanitized = sanitizePayload(err, { maxBytes: 2048, redactUuids: false });
  process.stderr.write(`[salvemundi/logging] cleanupExpiredLogs failed: ${JSON.stringify(sanitized)}\n`);
}

export async function cleanupExpiredLogs(
  db?: DatabaseClient,
  options?: CleanupExpiredLogsOptions
): Promise<CleanupExpiredLogsResult> {
  try {
    const now = options?.now ?? new Date();
    const nowMs = now.getTime();

    const telemetryCutoff = new Date(nowMs - RETENTION_DAYS.telemetry * MS_PER_DAY).toISOString();
    const healthCutoff = new Date(nowMs - RETENTION_DAYS.health * MS_PER_DAY).toISOString();
    const auditCutoff = new Date(nowMs - RETENTION_DAYS.audit * MS_PER_DAY).toISOString();
    const alertCutoff = new Date(nowMs - RETENTION_DAYS.alertResolved * MS_PER_DAY).toISOString();

    const targetDb = await resolveDatabase(db);

    const telemetryDeleted = await deleteMatchingLogs(
      targetDb,
      and(eq(system_logs.stream, 'telemetry'), lt(system_logs.created_at, telemetryCutoff))
    );

    const healthDeleted = await deleteMatchingLogs(
      targetDb,
      and(eq(system_logs.stream, 'health'), lt(system_logs.created_at, healthCutoff))
    );

    const auditDeleted = await deleteMatchingLogs(
      targetDb,
      and(eq(system_logs.stream, 'audit'), lt(system_logs.created_at, auditCutoff))
    );

    const alertDeleted = await deleteMatchingLogs(
      targetDb,
      and(
        eq(system_logs.stream, 'alert'),
        isNotNull(system_logs.resolved_at),
        lt(system_logs.resolved_at, alertCutoff)
      )
    );

    return {
      telemetryDeleted,
      healthDeleted,
      auditDeleted,
      alertDeleted,
    };
  } catch (err: unknown) {
    writeRetentionError(err);
    return {
      telemetryDeleted: 0,
      healthDeleted: 0,
      auditDeleted: 0,
      alertDeleted: 0,
    };
  }
}
