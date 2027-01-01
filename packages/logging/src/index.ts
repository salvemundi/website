export {
  DEFAULT_MAX_PAYLOAD_BYTES,
  formatDomainLabel,
  LEGACY_LOG_STATUSES,
  LOG_ACTOR_TYPES,
  LOG_DOMAINS,
  LOG_ENVIRONMENTS,
  LOG_OUTCOMES,
  LOG_SEVERITIES,
  LOG_STREAMS,
  normalizeLogEnvironment,
  RETENTION_DAYS,
} from './constants';
export type { LogEnvironment } from './constants';
export {
  CORRELATION_ID_HEADER,
  getCorrelationId,
  isValidCorrelationId,
  resolveCorrelationId,
  runWithCorrelationId,
  sanitizeCorrelationId,
  withCorrelationHeader,
} from './correlation';
export { computeDiff } from './diff';
export {
  createFastifyLoggerOptions,
  registerFastifyCorrelation,
  type FastifyCorrelationApp,
  type FastifyCorrelationReply,
  type FastifyCorrelationRequest,
  type FastifyLoggerOptions,
  type FastifyServerLoggingOptions,
} from './fastify';
export { buildFingerprint, normalizeFingerprintMessage } from './fingerprint';
export { createServiceLogger, inferDomainFromAction, logAction, logEvent } from './logger';
export {
  formatNdjsonLogLine,
  writeNdjsonLog,
  type NdjsonLogInput,
  type NdjsonLogLevel,
  type NdjsonLogRecord,
} from './ndjson';
export {
  EVENT_ACTIONS,
  EVENT_REGISTRY,
  getEventDefinition,
  normalizeLegacyStatus,
} from './registry';
export type { EventAction } from './registry';
export { cleanupExpiredLogs } from './retention';
export { redactString, sanitizePayload } from './sanitizer';
export type {
  CleanupExpiredLogsOptions,
  CleanupExpiredLogsResult,
  DatabaseClient,
  EventDefinition,
  EventSummaryContext,
  FingerprintInput,
  LegacyLogStatus,
  LogActionInput,
  LogActor,
  LogActorType,
  LogDiff,
  LogDomain,
  LogEventInput,
  LogImpersonator,
  LogOutcome,
  LogResource,
  LogSeverity,
  LogStream,
  NormalizedStatusResult,
  RedactStringOptions,
  SanitizeOptions,
  ServiceLogger,
  ServiceLoggerDefaults,
} from './types';
