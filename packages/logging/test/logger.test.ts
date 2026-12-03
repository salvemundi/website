import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import {
  createServiceLogger,
  formatDomainLabel,
  inferDomainFromAction,
  logAdminAction,
  logEvent,
  sanitizePayload,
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

describe('logEvent, logAdminAction & createServiceLogger', () => {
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

  it('catches DB errors without throwing and writes a sanitized message to stderr', async () => {
    const { db } = createMockInsertDb(true);
    const stderrSpy = spyOn(process.stderr, 'write').mockImplementation(() => true);

    const result = await logEvent({ action: 'sync.job.completed' }, db);
    expect(result).toBeUndefined();

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    const written = String(stderrSpy.mock.calls[0][0]);
    expect(written).toContain('[REDACTED_CONNECTION_STRING]');
    expect(written).not.toContain('secret');
  });

  it('logAdminAction sets audit stream, actorType user, impersonation chain, and diff', async () => {
    const { db, calls } = createMockInsertDb();

    await logAdminAction(
      {
        action: 'activiteiten.activity.updated',
        actorId: 'admin-1',
        actorLabel: 'Admin User',
        impersonatedById: 'impersonator-9',
        impersonatedByLabel: 'Super Admin',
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
    expect(inserted.impersonated_by_label).toBe('Super Admin');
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

    logger.logInfo('Processing payment for user@salvemundi.nl');
    logger.safeConsoleError('Payment failed', new Error('Bearer secret999'));

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    expect(String(stdoutSpy.mock.calls[0][0])).toContain('[MASKED_EMAIL]');
    expect(stderrSpy).toHaveBeenCalledTimes(1);
    expect(String(stderrSpy.mock.calls[0][0])).toContain('[REDACTED_BEARER]');
  });

  it('routes failed logAdminAction to alert stream and handles unknown actions gracefully', async () => {
    const { db, calls } = createMockInsertDb();

    await logAdminAction(
      {
        action: 'activiteiten.activity.updated',
        outcome: 'failure',
        severity: 'error',
        actorId: 'admin-1',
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
