import { describe, expect, it, vi } from 'vitest';
import {
  EVENT_ACTIONS,
  EVENT_REGISTRY,
  LOG_DOMAINS,
  LOG_OUTCOMES,
  LOG_SEVERITIES,
  LOG_STREAMS,
  getEventDefinition,
  normalizeLegacyStatus,
} from '../src/index';

const M1_BACKFILL_ACTIONS = [
  'mail.message.sent',
  'mail.message.failed',
  'finance.payment.succeeded',
  'sync.membership.renewed',
  'sync.membership.provisioned',
  'sync.job.completed',
  'sync.membership.provisioning_failed',
  'auth.impersonation.started',
  'auth.impersonation.ended',
  'activiteiten.signup.checked_in',
  'activiteiten.signup.checked_out',
  'activiteiten.signup.scanned',
  'activiteiten.activity.created',
  'activiteiten.activity.updated',
  'activiteiten.activity.deleted',
  'activiteiten.signup.deleted',
  'activiteiten.signup.manual_created',
  'activiteiten.mail.bulk_sent',
  'reis.trip.updated',
  'reis.trip.visibility_toggled',
  'reis.signup.status_updated',
  'reis.signup.activities_updated',
  'reis.signup.updated',
  'reis.signup.deleted',
  'webshop.product.created',
  'webshop.product.updated',
  'webshop.drop_window.created',
  'webshop.drop_window.updated',
  'webshop.drop_window.deleted',
  'webshop.order.picked_up_toggled',
  'leden.membership.renewed',
  'leden.profile.updated',
  'leden.azure_membership.failed',
  'leden.azure_membership.updated',
  'systeem.settings.updated',
  'systeem.sticker.deleted',
  'vacatures.vacancy.created',
  'vacatures.vacancy.updated',
  'vacatures.vacancy.deleted',
] as const;

describe('EVENT_REGISTRY', () => {
  it('contains all 69 expected actions including all 39 M1 backfill actions with valid metadata', () => {
    expect(EVENT_ACTIONS).toHaveLength(69);

    for (const action of M1_BACKFILL_ACTIONS) {
      expect(getEventDefinition(action)).toBeDefined();
    }

    for (const [key, def] of Object.entries(EVENT_REGISTRY)) {
      expect(def.action).toBe(key);
      expect(key).toMatch(/^[a-z]+\.[a-z_]+\.[a-z_]+$/);
      expect(key.startsWith(`${def.domain}.`)).toBe(true);
      expect(LOG_STREAMS).toContain(def.stream);
      expect(LOG_DOMAINS).toContain(def.domain);
      expect(LOG_SEVERITIES).toContain(def.defaultSeverity);
      expect(LOG_OUTCOMES).toContain(def.defaultOutcome);
      expect(def.legacyType.length).toBeGreaterThan(0);

      const fallbackDesc = def.describe();
      expect(fallbackDesc.length).toBeGreaterThan(0);

      const targetDesc = def.describe({ resourceLabel: 'ALV 2026' });
      expect(targetDesc).toContain('ALV 2026');
    }
  });

  it('returns undefined safely for unknown or prototype property names', () => {
    expect(getEventDefinition('non.existent.action')).toBeUndefined();
    expect(getEventDefinition('toString')).toBeUndefined();
    expect(getEventDefinition('constructor')).toBeUndefined();
  });

  it('imports cleanly without throwing when all DB environment variables are unset', async () => {
    const keys = ['DATABASE_URL', 'DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'DB_PORT', 'VPN_IP'] as const;
    const saved = new Map<string, string | undefined>(
      keys.map((key) => {
        const raw: unknown = Reflect.get(process.env, key);
        return [key, typeof raw === 'string' ? raw : undefined];
      })
    );

    try {
      for (const key of keys) {
        Reflect.deleteProperty(process.env, key);
      }
      vi.resetModules();
      const mod = await import('../src/index.js');
      expect(mod.EVENT_ACTIONS).toHaveLength(69);
      expect(typeof mod.redactString).toBe('function');
      expect(typeof mod.logEvent).toBe('function');
      expect(typeof mod.cleanupExpiredLogs).toBe('function');
    } finally {
      for (const [key, val] of saved.entries()) {
        if (val === undefined) {
          Reflect.deleteProperty(process.env, key);
        } else {
          Reflect.set(process.env, key, val);
        }
      }
    }
  });
});

describe('normalizeLegacyStatus', () => {
  it('standardizes ERROR/FAILED, WARNING/WARN, INFO/DEBUG, and SUCCESS statuses', () => {
    expect(normalizeLegacyStatus('ERROR')).toEqual({ status: 'FAILED', outcome: 'failure' });
    expect(normalizeLegacyStatus('failed')).toEqual({ status: 'FAILED', outcome: 'failure' });
    expect(normalizeLegacyStatus('WARNING')).toEqual({ status: 'WARNING', outcome: 'success' });
    expect(normalizeLegacyStatus('warn')).toEqual({ status: 'WARNING', outcome: 'success' });
    expect(normalizeLegacyStatus('INFO')).toEqual({ status: 'INFO', outcome: 'success' });
    expect(normalizeLegacyStatus('debug')).toEqual({ status: 'INFO', outcome: 'success' });
    expect(normalizeLegacyStatus('SUCCESS')).toEqual({ status: 'SUCCESS', outcome: 'success' });
    expect(normalizeLegacyStatus('SUCCESS', 'error')).toEqual({
      status: 'FAILED',
      outcome: 'failure',
    });
    expect(normalizeLegacyStatus('SUCCESS', 'critical')).toEqual({
      status: 'FAILED',
      outcome: 'failure',
    });
  });
});
