import type { db as defaultDb } from '@salvemundi/db';
import type {
  LEGACY_LOG_STATUSES,
  LOG_ACTOR_TYPES,
  LOG_DOMAINS,
  LOG_OUTCOMES,
  LOG_SEVERITIES,
  LOG_STREAMS,
} from './constants';

export type DatabaseClient = typeof defaultDb;

export type LogStream = (typeof LOG_STREAMS)[number];
export type KnownLogDomain = (typeof LOG_DOMAINS)[number];
export type LogDomain = KnownLogDomain | (string & {});
export type LogSeverity = (typeof LOG_SEVERITIES)[number];
export type LogOutcome = (typeof LOG_OUTCOMES)[number];
export type LogActorType = (typeof LOG_ACTOR_TYPES)[number];
export type LegacyLogStatus = (typeof LEGACY_LOG_STATUSES)[number];

export interface LogActor {
  type?: LogActorType;
  id?: string | null;
  label?: string | null;
}

export interface LogImpersonator {
  id?: string | null;
  label?: string | null;
}

export interface LogResource {
  type?: string | null;
  id?: string | null;
  label?: string | null;
}

export interface LogDiff {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface SanitizeOptions {
  maxBytes?: number;
  redactUuids?: boolean;
  redactEmails?: boolean;
}

export interface RedactStringOptions {
  redactUuids?: boolean;
  redactEmails?: boolean;
}

export interface EventSummaryContext {
  actorLabel?: string | null;
  resourceLabel?: string | null;
  resourceId?: string | null;
  resourceType?: string | null;
  metadata?: Record<string, unknown>;
  errorMessage?: string | null;
}

export interface EventDefinition<TAction extends string = string> {
  action: TAction;
  stream: LogStream;
  domain: LogDomain;
  defaultSeverity: LogSeverity;
  defaultOutcome: LogOutcome;
  legacyType: string;
  describe: (ctx?: EventSummaryContext) => string;
}

export interface LogEventInput {
  action: string;
  stream?: LogStream;
  domain?: LogDomain;
  severity?: LogSeverity;
  outcome?: LogOutcome;
  status?: string;
  legacyType?: string;
  actorType?: LogActorType;
  actorId?: string | null;
  actorLabel?: string | null;
  actor?: LogActor;
  impersonatedById?: string | null;
  impersonatedByLabel?: string | null;
  impersonatedBy?: LogImpersonator | null;
  resourceType?: string | null;
  resourceId?: string | null;
  resourceLabel?: string | null;
  resource?: LogResource;
  summary?: string | null;
  message?: string | null;
  errorMessage?: string | null;
  fingerprint?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  diff?: LogDiff | null;
  metadata?: Record<string, unknown> | null;
  payload?: Record<string, unknown> | null;
  error?: unknown;
}

export type LogAdminActionInput = LogEventInput;

export type ServiceLoggerDefaults = Omit<Partial<LogEventInput>, 'action'>;

export interface ServiceLogger {
  logEvent: (input: LogEventInput) => Promise<void>;
  info: (action: string, options?: Omit<LogEventInput, 'action' | 'severity'>) => Promise<void>;
  warn: (action: string, options?: Omit<LogEventInput, 'action' | 'severity'>) => Promise<void>;
  error: (
    action: string,
    error?: unknown,
    options?: Omit<LogEventInput, 'action' | 'severity' | 'error'>
  ) => Promise<void>;
  audit: (action: string, options?: Omit<LogEventInput, 'action' | 'stream'>) => Promise<void>;
  logInfo: (message: string, meta?: Record<string, unknown>) => void;
  logWarn: (message: string, meta?: Record<string, unknown>) => void;
  safeConsoleError: (message: string, error?: unknown, meta?: Record<string, unknown>) => void;
}

export interface CleanupExpiredLogsOptions {
  now?: Date;
}

export interface CleanupExpiredLogsResult {
  telemetryDeleted: number;
  healthDeleted: number;
  auditDeleted: number;
  alertDeleted: number;
}

export interface FingerprintInput {
  action: string;
  domain?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  message?: string | null;
}

export interface NormalizedStatusResult {
  status: LegacyLogStatus;
  outcome: LogOutcome;
}
