export const LOG_STREAMS = ['alert', 'audit', 'health', 'telemetry'] as const;

export const LOG_ENVIRONMENTS = ['prod', 'acc'] as const;
export type LogEnvironment = (typeof LOG_ENVIRONMENTS)[number];

export function normalizeLogEnvironment(value: string | null | undefined): LogEnvironment | null {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'prod' || normalized === 'acc') {
    return normalized;
  }
  return null;
}

export const LOG_DOMAINS = [
  'auth',
  'leden',
  'commissies',
  'activiteiten',
  'camera',
  'cobo',
  'intro',
  'kroegentocht',
  'nda',
  'reis',
  'webshop',
  'finance',
  'mail',
  'sync',
  'vacatures',
  'frontend',
  'infra',
  'systeem',
] as const;

export const LOG_SEVERITIES = ['debug', 'info', 'warning', 'error', 'critical'] as const;

export const LOG_OUTCOMES = ['success', 'failure'] as const;

export const LOG_ACTOR_TYPES = ['user', 'system', 'service', 'webhook', 'cron'] as const;

export const LEGACY_LOG_STATUSES = ['SUCCESS', 'FAILED', 'INFO', 'WARNING'] as const;

export const RETENTION_DAYS = {
  telemetry: 30,
  health: 90,
  audit: 365,
  alertResolved: 365,
} as const;

export const DEFAULT_MAX_PAYLOAD_BYTES = 16384;

const IRREGULAR_DOMAIN_LABELS = new Map<string, string>([
  ['auth', 'Authenticatie'],
  ['cobo', 'COBO'],
  ['nda', 'NDA'],
  ['finance', 'Financiën'],
  ['mail', 'E-mail'],
  ['sync', 'Synchronisatie'],
  ['infra', 'Infrastructuur'],
]);

/**
 * Formats any domain slug into a human-readable Dutch/UI label without
 * restricting new modules to a closed compile-time enum.
 */
export function formatDomainLabel(domain: string | null | undefined): string {
  const normalized = domain?.trim().toLowerCase() ?? '';
  if (!normalized) {
    return 'Onbekend';
  }
  const irregular = IRREGULAR_DOMAIN_LABELS.get(normalized);
  if (irregular) {
    return irregular;
  }
  const spaced = normalized.replace(/[_.-]+/g, ' ').trim();
  if (!spaced) {
    return 'Onbekend';
  }
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
