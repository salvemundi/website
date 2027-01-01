import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import {
  createServiceLogger,
  formatDomainLabel,
  getCorrelationId,
  inferDomainFromAction,
  logAction,
  logEvent,
  resolveCorrelationId,
  runWithCorrelationId,
  sanitizePayload,
  withCorrelationHeader,
  type DatabaseClient,
} from '../src/index';
import vm from 'node:vm';

interface MockInsertCall {
  table: unknown;
  values: Record<string, unknown>;
}

function createMockInsertDb(shouldReject = false): {
  db: DatabaseClient;
  calls: MockInsertCall[];
} {
  const calls: MockInsertCall[] = [];
  const mockDb = {
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        if (shouldReject) {
          throw new Error('DB connection lost for postgres://user:secret@internal-postgres:5432/db');
        }
        calls.push({ table, values });
        return [];
      },
    }),
  };

  return { db: mockDb as unknown as DatabaseClient, calls };
}

describe('logEvent, logAction & createServiceLogger', () => {
  afterEach(() => {
    mock.restore();
  });

  it('writes structured fields, legacy fallback columns, sanitized metadata, diff, and fingerprint', async () => {
    const { db, calls } = createMockInsertDb();

    await logEvent(
      {
        action: 'mail.message.failed',
        actorType: 'service',
        actorLabel: 'mail-service',
        resourceType: 'email',
        resourceId: 'job-42',
        resourceLabel: 'Welkomstmail',
        errorMessage: 'SMTP error for lid@salvemundi.nl at 2026-11-25T10:00:00Z',
        metadata: {
          password: 'hidden',
          memberId: '550e8400-e29b-41d4-a716-446655440000',
        },
      },
      db
    );

    expect(calls).toHaveLength(1);
    const inserted = calls[0].values;
    expect(inserted.type).toBe('system_mail_error');
    expect(inserted.status).toBe('FAILED');
    expect(inserted.stream).toBe('alert');
    expect(inserted.domain).toBe('mail');
    expect(inserted.action).toBe('mail.message.failed');
    expect(inserted.severity).toBe('error');
    expect(inserted.outcome).toBe('failure');
    expect(inserted.actor_type).toBe('service');
    expect(inserted.actor_label).toBe('mail-service');
    expect(inserted.resource_type).toBe('email');
    expect(inserted.resource_id).toBe('job-42');
    expect(inserted.resource_label).toBe('Welkomstmail');
    expect(inserted.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(inserted.summary).toContain('[MASKED_EMAIL]');
    expect(inserted.metadata).toEqual({
      password: '[REDACTED]',
      memberId: '550e8400-e29b-41d4-a716-446655440000',
    });
  });

  it('catches DB errors without throwing and writes a sanitized NDJSON line to stderr', async () => {
    const { db } = createMockInsertDb(true);
    const stderrSpy = spyOn(process.stderr, 'write').mockImplementation(() => true);

    const result = await runWithCorrelationId('corr-db-fail-1', () =>
      logEvent({ action: 'sync.job.completed' }, db)
    );
    expect(result).toBe(false);

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    const written = String(stderrSpy.mock.calls[0][0]);
    const parsed = JSON.parse(written) as Record<string, unknown>;
    expect(parsed.level).toBe('error');
    expect(parsed.service).toBe('salvemundi-logging');
    expect(parsed.correlationId).toBe('corr-db-fail-1');
    expect(typeof parsed.ts).toBe('string');
    expect(written).toContain('[REDACTED_CONNECTION_STRING]');
    expect(written).not.toContain('secret');
  });

  it('normalizes ENV_NAME strictly to canonical prod, acc, or null while allowing acc audit logs', async () => {
    const prevEnvName = process.env.ENV_NAME;
    try {
      const { db, calls } = createMockInsertDb();

      process.env.ENV_NAME = 'acc';
      await logEvent({ action: 'commissies.leader.updated' }, db);

      process.env.ENV_NAME = 'prod';
      await logEvent({ action: 'commissies.leader.updated' }, db);

      process.env.ENV_NAME = 'acceptance';
      await logEvent({ action: 'commissies.leader.updated' }, db);

      expect(calls).toHaveLength(3);
      expect(calls[0]?.values.environment).toBe('acc');
      expect(calls[1]?.values.environment).toBe('prod');
      expect(calls[2]?.values.environment).toBeNull();
    } finally {
      if (prevEnvName === undefined) delete process.env.ENV_NAME;
      else process.env.ENV_NAME = prevEnvName;
    }
  });

  it('logAction sets audit stream, actorType user, impersonation chain, and diff', async () => {
    const { db, calls } = createMockInsertDb();

    await logAction(
      {
        action: 'activiteiten.activity.updated',
        actorId: 'beheer-1',
        actorLabel: 'Beheerder',
        impersonatedById: 'impersonator-9',
        impersonatedByLabel: 'ICT Lid',
        resourceType: 'event',
        resourceId: '101',
        resourceLabel: 'Borrel',
        before: { title: 'Oude Borrel', capacity: 40 },
        after: { title: 'Nieuwe Borrel', capacity: 40 },
      },
      db
    );

    expect(calls).toHaveLength(1);
    const inserted = calls[0].values;
    expect(inserted.stream).toBe('audit');
    expect(inserted.actor_type).toBe('user');
    expect(inserted.impersonated_by_id).toBe('impersonator-9');
    expect(inserted.impersonated_by_label).toBe('ICT Lid');
    expect(inserted.diff).toEqual({
      before: { title: 'Oude Borrel' },
      after: { title: 'Nieuwe Borrel' },
    });
  });

  it('createServiceLogger binds service identity and sanitizes stdout/stderr helpers without double-logging', async () => {
    const { db, calls } = createMockInsertDb();
    const stdoutSpy = spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderrSpy = spyOn(process.stderr, 'write').mockImplementation(() => true);

    const logger = createServiceLogger('finance-service', { domain: 'finance' }, db);

    await logger.info('finance.payment.succeeded', {
      legacyType: 'system_event_signup_payment',
      resourceType: 'transaction',
      resourceId: 'tr_123',
    });
    await logger.error('finance.payment.failed', new Error('Boom Bearer token123'));

    expect(calls).toHaveLength(2);
    expect(calls[0].values.actor_type).toBe('service');
    expect(calls[0].values.actor_label).toBe('finance-service');
    expect(calls[0].values.type).toBe('system_event_signup_payment');
    expect(calls[1].values.status).toBe('FAILED');
    expect(calls[1].values.outcome).toBe('failure');

    logger.logInfo('Processing payment for user@salvemundi.nl', { paymentId: 'tr_123' });
    logger.safeConsoleError('Payment failed', new Error('Bearer secret999'));

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const stdoutParsed = JSON.parse(String(stdoutSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(stdoutParsed.level).toBe('info');
    expect(stdoutParsed.service).toBe('finance-service');
    expect(stdoutParsed.msg).toContain('[MASKED_EMAIL]');
    expect(stdoutParsed.meta).toEqual({ paymentId: 'tr_123' });
    expect(typeof stdoutParsed.ts).toBe('string');

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    const stderrParsed = JSON.parse(String(stderrSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(stderrParsed.level).toBe('error');
    expect(stderrParsed.service).toBe('finance-service');
    expect(JSON.stringify(stderrParsed)).toContain('[REDACTED_BEARER]');
  });

  it('propagates correlationId via AsyncLocalStorage into NDJSON logs and system_logs metadata', async () => {
    const { db, calls } = createMockInsertDb();
    const stdoutSpy = spyOn(process.stdout, 'write').mockImplementation(() => true);
    const logger = createServiceLogger('mail-service', { domain: 'mail' }, db);

    await runWithCorrelationId('req-trace-42', async () => {
      await Promise.resolve();
      expect(getCorrelationId()).toBe('req-trace-42');
      logger.logInfo('Processing event', { paymentId: 'tr_42' });
      await logger.info('mail.message.sent', { metadata: { template_id: 'payment_confirmed' } });
      await logger.info('mail.message.sent', {
        metadata: { correlationId: 'explicit-override', template_id: 'other' },
      });
    });

    expect(getCorrelationId()).toBeUndefined();
    const parsedLine = JSON.parse(String(stdoutSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(parsedLine.correlationId).toBe('req-trace-42');
    expect(parsedLine.service).toBe('mail-service');
    expect(parsedLine.meta).toEqual({ paymentId: 'tr_42' });

    expect(calls).toHaveLength(2);
    expect((calls[0].values.metadata as Record<string, unknown>).correlationId).toBe('req-trace-42');
    expect((calls[1].values.metadata as Record<string, unknown>).correlationId).toBe('explicit-override');
  });

  it('validates correlation headers and replaces invalid or overly long values with a UUID', () => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(resolveCorrelationId('valid_id-123:abc.1')).toBe('valid_id-123:abc.1');
    expect(resolveCorrelationId('invalid\nid')).toMatch(uuidRegex);
    expect(resolveCorrelationId('a'.repeat(129))).toMatch(uuidRegex);
    expect(resolveCorrelationId('   ')).toMatch(uuidRegex);

    const headers = runWithCorrelationId('ctx-99', () =>
      withCorrelationHeader({ Authorization: 'Bearer tok' })
    );
    expect(headers['x-correlation-id']).toBe('ctx-99');
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('routes failed logAction to alert stream and handles unknown actions gracefully', async () => {
    const { db, calls } = createMockInsertDb();

    await logAction(
      {
        action: 'activiteiten.activity.updated',
        outcome: 'failure',
        severity: 'error',
        actorId: 'beheer-1',
        errorMessage: 'Opslaan mislukt',
      },
      db
    );
    await logEvent(
      {
        action: 'custom.unregistered.event',
        domain: 'systeem',
        stream: 'telemetry',
      },
      db
    );

    expect(calls).toHaveLength(2);
    expect(calls[0].values.stream).toBe('alert');
    expect(calls[0].values.status).toBe('FAILED');
    expect(calls[0].values.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(calls[1].values.action).toBe('custom.unregistered.event');
    expect(calls[1].values.type).toBe('custom.unregistered.event');
  });

  it('infers dynamic domains from action prefixes and formats labels dynamically', async () => {
    const { db, calls } = createMockInsertDb();

    await logEvent(
      {
        action: 'camera.loan.created',
        stream: 'audit',
      },
      db
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].values.domain).toBe('camera');
    expect(inferDomainFromAction('borrel_bar.shift.updated')).toBe('borrel_bar');
    expect(inferDomainFromAction('flat_action')).toBe('systeem');
    expect(formatDomainLabel('finance')).toBe('Financiën');
    expect(formatDomainLabel('camera')).toBe('Camera');
    expect(formatDomainLabel('borrel_bar')).toBe('Borrel bar');
    expect(formatDomainLabel('')).toBe('Onbekend');
  });

  it('sanitizes cross-realm VM Error instances without losing message or redaction', () => {
    const vmError = vm.runInNewContext('new Error("Auth header Bearer super-secret-jwt-123")');
    const result = sanitizePayload({ err: vmError }) as {
      err: { name?: string; message?: string };
    };

    expect(result.err.name).toBe('Error');
    expect(result.err.message).toContain('[REDACTED_BEARER]');
    expect(result.err.message).not.toContain('super-secret-jwt-123');
  });
});
