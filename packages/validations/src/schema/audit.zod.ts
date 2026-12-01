import { z } from 'zod';

export const PendingSignupSchema = z.object({
    id: z.string(),
    created_at: z.string(),
    email: z.string().email(),
    first_name: z.string().optional().nullable(),
    last_name: z.string().optional().nullable(),
    product_name: z.string(),
    amount: z.number(),
    approval_status: z.enum(['pending', 'approved', 'rejected', 'auto_approved']),
    payment_status: z.string(),
    coupon_code: z.string().optional().nullable(),
    type: z.enum(['membership_new', 'membership_renewal'])
});

export type PendingSignup = z.infer<typeof PendingSignupSchema>;

export const AuditSettingsSchema = z.object({
    manual_approval: z.boolean().default(false)
});

export type AuditSettings = z.infer<typeof AuditSettingsSchema>;

export const QueueTaskSchema = z.object({
    email: z.string().email().optional().nullable(),
    userId: z.string().optional().nullable(),
    retries: z.number(),
    maxRetries: z.number(),
});

export type QueueTask = z.infer<typeof QueueTaskSchema>;

export const QueueInfoSchema = z.object({
    count: z.number(),
    samples: z.array(QueueTaskSchema),
});

export type QueueInfo = z.infer<typeof QueueInfoSchema>;

export const LOG_STREAMS = ['alert', 'audit', 'health', 'telemetry'] as const;
export const LogStreamSchema = z.enum(LOG_STREAMS);
export type LogStream = z.infer<typeof LogStreamSchema>;

export const LOG_DOMAINS = [
    'auth',
    'leden',
    'activiteiten',
    'reis',
    'webshop',
    'finance',
    'mail',
    'sync',
    'vacatures',
    'systeem',
] as const;
export type KnownLogDomain = (typeof LOG_DOMAINS)[number];
export type LogDomain = KnownLogDomain | (string & {});
export const LogDomainSchema = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .transform((val): LogDomain => val);

export const LOG_SEVERITIES = ['debug', 'info', 'warning', 'error', 'critical'] as const;
export const LogSeveritySchema = z.enum(LOG_SEVERITIES);
export type LogSeverity = z.infer<typeof LogSeveritySchema>;

export const LOG_OUTCOMES = ['success', 'failure'] as const;
export const LogOutcomeSchema = z.enum(LOG_OUTCOMES);
export type LogOutcome = z.infer<typeof LogOutcomeSchema>;

export const LOG_ACTOR_TYPES = ['user', 'system', 'service', 'webhook', 'cron'] as const;
export const LogActorTypeSchema = z.enum(LOG_ACTOR_TYPES);
export type LogActorType = z.infer<typeof LogActorTypeSchema>;

export const SystemLogDiffSchema = z.object({
    before: z.record(z.string(), z.unknown()).optional(),
    after: z.record(z.string(), z.unknown()).optional(),
});
export type SystemLogDiff = z.infer<typeof SystemLogDiffSchema>;

function normalizeLogPayload(val: unknown): unknown {
    if (val === null || val === undefined) {
        return null;
    }
    if (typeof val === 'string') {
        try {
            const parsed: unknown = JSON.parse(val);
            if (Array.isArray(parsed)) {
                return { items: parsed };
            }
            if (typeof parsed === 'object' && parsed !== null) {
                return parsed;
            }
        } catch {
            // Fall through to raw wrapper
        }
        return { raw: val };
    }
    if (Array.isArray(val)) {
        return { items: val };
    }
    if (typeof val !== 'object') {
        return { raw: val };
    }
    return val;
}

export const SystemLogSchema = z.object({
    // Legacy fields (retained for backward compatibility)
    id: z.string(),
    type: z.string(),
    status: z.string(),
    payload: z.preprocess(normalizeLogPayload, z.record(z.string(), z.any()).nullable()),
    created_at: z.string(),
    acknowledged_at: z.string().nullable().optional(),

    // Structured logging fields (F1)
    environment: z.string().nullable().optional(),
    stream: LogStreamSchema.nullable().optional(),
    domain: LogDomainSchema.nullable().optional(),
    action: z.string().nullable().optional(),
    severity: LogSeveritySchema.nullable().optional(),
    outcome: LogOutcomeSchema.nullable().optional(),
    actor_type: LogActorTypeSchema.nullable().optional(),
    actor_id: z.string().nullable().optional(),
    actor_label: z.string().nullable().optional(),
    impersonated_by_id: z.string().nullable().optional(),
    impersonated_by_label: z.string().nullable().optional(),
    resource_type: z.string().nullable().optional(),
    resource_id: z.string().nullable().optional(),
    resource_label: z.string().nullable().optional(),
    summary: z.string().nullable().optional(),
    fingerprint: z.string().nullable().optional(),
    diff: SystemLogDiffSchema.nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
    resolved_at: z.string().nullable().optional(),
    resolved_by: z.string().nullable().optional(),
    resolution_note: z.string().nullable().optional(),
});

export type SystemLog = z.infer<typeof SystemLogSchema>;

const IsoDateStringSchema = z
    .string()
    .trim()
    .pipe(z.union([z.iso.date(), z.iso.datetime({ offset: true, local: true })]));

export const LogFilterSchema = z.object({
    stream: LogStreamSchema.optional(),
    domain: LogDomainSchema.optional(),
    severity: LogSeveritySchema.optional(),
    outcome: LogOutcomeSchema.optional(),
    actor: z.string().trim().min(1).optional(),
    search: z.string().trim().optional(),
    from: IsoDateStringSchema.optional(),
    to: IsoDateStringSchema.optional(),
    onlyOpenAlerts: z.boolean().optional(),
    limit: z.number().int().min(1).max(200).default(50),
    offset: z.number().int().min(0).default(0),
}).refine(
    (data) => {
        if (data.from && data.to) {
            return Date.parse(data.from) <= Date.parse(data.to);
        }
        return true;
    },
    { message: 'Begindatum (from) mag niet na einddatum (to) liggen.', path: ['from'] }
);

export type LogFilter = z.infer<typeof LogFilterSchema>;
export type LogFilterInput = z.input<typeof LogFilterSchema>;

export const AlertGroupSchema = z.object({
    fingerprint: z.string(),
    action: z.string().nullable().optional(),
    domain: LogDomainSchema.nullable().optional(),
    severity: LogSeveritySchema.nullable().optional(),
    summary: z.string().nullable().optional(),
    count: z.number().int().nonnegative(),
    firstSeen: z.string(),
    lastSeen: z.string(),
    acknowledgedAt: z.string().nullable().optional(),
    resolvedAt: z.string().nullable().optional(),
    resolvedBy: z.string().nullable().optional(),
    resolutionNote: z.string().nullable().optional(),
    sampleLogId: z.string(),
    latestStatus: z.string(),
    resourceType: z.string().nullable().optional(),
    resourceId: z.string().nullable().optional(),
    resourceLabel: z.string().nullable().optional(),
    actorLabel: z.string().nullable().optional(),
});

export type AlertGroup = z.infer<typeof AlertGroupSchema>;

export const LoggingTrendPointSchema = z.object({
    date: z.string(),
    alerts: z.number().int().nonnegative(),
    audit: z.number().int().nonnegative(),
    health: z.number().int().nonnegative(),
    telemetry: z.number().int().nonnegative(),
    errors: z.number().int().nonnegative(),
});

export type LoggingTrendPoint = z.infer<typeof LoggingTrendPointSchema>;

export const DomainBreakdownPointSchema = z.object({
    domain: z.string(),
    count: z.number().int().nonnegative(),
    errorCount: z.number().int().nonnegative(),
});

export type DomainBreakdownPoint = z.infer<typeof DomainBreakdownPointSchema>;

export const LoggingStatsSchema = z.object({
    openAlertsCount: z.number().int().nonnegative(),
    criticalAlertsCount: z.number().int().nonnegative(),
    adminActions24h: z.number().int().nonnegative(),
    errors24h: z.number().int().nonnegative(),
    pendingSignupsCount: z.number().int().nonnegative(),
    lastSyncStatus: z.enum(['success', 'warning', 'failed', 'unknown']).default('unknown'),
    lastSyncAt: z.string().nullable().optional(),
    trend: z.array(LoggingTrendPointSchema),
    domainBreakdown: z.array(DomainBreakdownPointSchema),
});

export type LoggingStats = z.infer<typeof LoggingStatsSchema>;

export const ResolveAlertSchema = z.object({
    logId: z.string().uuid().optional(),
    logIds: z.array(z.string().uuid()).max(1000).optional(),
    fingerprint: z.string().trim().min(1).max(128).optional(),
    fingerprints: z.array(z.string().trim().min(1).max(128)).max(500).optional(),
    resolution_note: z.string().trim().min(1, 'Resolutienotitie mag niet leeg zijn.').max(2000).optional().nullable(),
}).refine(
    (data) =>
        Boolean(data.logId) ||
        Boolean(data.fingerprint) ||
        (data.logIds !== undefined && data.logIds.length > 0) ||
        (data.fingerprints !== undefined && data.fingerprints.length > 0),
    { message: 'Geef een logId, logIds, fingerprint of fingerprints op.' }
);

export type ResolveAlertInput = z.infer<typeof ResolveAlertSchema>;

export const ResolveAllOpenAlertsSchema = z.object({
    domain: LogDomainSchema.optional(),
    severity: LogSeveritySchema.optional(),
    search: z.string().trim().optional(),
    resolution_note: z.string().trim().min(1, 'Resolutienotitie mag niet leeg zijn.').max(2000).optional().nullable(),
});

export type ResolveAllOpenAlertsInput = z.infer<typeof ResolveAllOpenAlertsSchema>;
