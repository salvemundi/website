import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { cleanupExpiredLogs, RETENTION_DAYS, type DatabaseClient } from '../src/index';

interface RecordedDelete {
  sql: string;
  params: unknown[];
}

function createRetentionMockDb(counts: [number, number, number, number]): {
  db: DatabaseClient;
  queries: RecordedDelete[];
} {
  const dialect = new PgDialect();
  const queries: RecordedDelete[] = [];
  let idx = 0;

  const mockDb = {
    delete: () => ({
      where: (predicate: unknown) => {
        const compiled = dialect.sqlToQuery(predicate as never);
        queries.push({ sql: compiled.sql, params: compiled.params });
        const count = counts.at(idx) ?? 0;
        idx += 1;
        return {
          returning: async () =>
            Array.from({ length: count }, (_, rowIndex) => ({ id: `row-${rowIndex}` })),
        };
      },
    }),
  };

  return { db: mockDb as unknown as DatabaseClient, queries };
}

describe('cleanupExpiredLogs', () => {
  afterEach(() => {
    mock.restore();
  });

  it('enforces exact retention cutoffs for all 4 streams and excludes stream IS NULL and open alerts', async () => {
    expect(RETENTION_DAYS).toEqual({
      telemetry: 30,
      health: 90,
      audit: 365,
      alertResolved: 365,
    });

    const now = new Date('2026-11-25T12:00:00.000Z');
    const { db, queries } = createRetentionMockDb([10, 4, 2, 1]);

    const result = await cleanupExpiredLogs(db, { now });

    expect(result).toEqual({
      telemetryDeleted: 10,
      healthDeleted: 4,
      auditDeleted: 2,
      alertDeleted: 1,
    });

    expect(queries).toHaveLength(4);

    const expectedTelemetry = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    const expectedHealth = new Date(now.getTime() - 90 * 86_400_000).toISOString();
    const expectedAudit = new Date(now.getTime() - 365 * 86_400_000).toISOString();
    const expectedAlert = new Date(now.getTime() - 365 * 86_400_000).toISOString();

    expect(queries[0].sql).toContain('"stream" = $1');
    expect(queries[0].sql).toContain('"created_at" < $2');
    expect(queries[0].params).toEqual(['telemetry', expectedTelemetry]);

    expect(queries[1].sql).toContain('"stream" = $1');
    expect(queries[1].sql).toContain('"created_at" < $2');
    expect(queries[1].params).toEqual(['health', expectedHealth]);

    expect(queries[2].sql).toContain('"stream" = $1');
    expect(queries[2].sql).toContain('"created_at" < $2');
    expect(queries[2].params).toEqual(['audit', expectedAudit]);

    // Alerts must filter by resolved_at IS NOT NULL AND resolved_at < cutoff (never created_at, never open alerts)
    expect(queries[3].sql).toContain('"stream" = $1');
    expect(queries[3].sql).toContain('"resolved_at" is not null');
    expect(queries[3].sql).toContain('"resolved_at" < $2');
    expect(queries[3].sql).not.toContain('"created_at"');
    expect(queries[3].params).toEqual(['alert', expectedAlert]);
  });

  it('catches DB errors without throwing and returns zero counts', async () => {
    const stderrSpy = spyOn(process.stderr, 'write').mockImplementation(() => true);
    const failingDb = {
      delete: () => ({
        where: () => ({
          returning: async () => {
            throw new Error('Cleanup failed');
          },
        }),
      }),
    } as unknown as DatabaseClient;

    const result = await cleanupExpiredLogs(failingDb);

    expect(result).toEqual({
      telemetryDeleted: 0,
      healthDeleted: 0,
      auditDeleted: 0,
      alertDeleted: 0,
    });
    expect(stderrSpy).toHaveBeenCalledTimes(1);
  });

  it('supports rowCount result objects when returning() is not available', async () => {
    const rowCounts = [5, 3, 2, 1];
    let idx = 0;
    const rowCountDb = {
      delete: () => ({
        where: async () => {
          const rowCount = rowCounts.at(idx) ?? 0;
          idx += 1;
          return { rowCount };
        },
      }),
    } as unknown as DatabaseClient;

    const result = await cleanupExpiredLogs(rowCountDb);
    expect(result).toEqual({
      telemetryDeleted: 5,
      healthDeleted: 3,
      auditDeleted: 2,
      alertDeleted: 1,
    });
  });
});
