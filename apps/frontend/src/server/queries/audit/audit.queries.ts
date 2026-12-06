import 'server-only';
import { db, schema } from '@salvemundi/db';
import {
    and,
    count,
    desc,
    eq,
    gte,
    ilike,
    inArray,
    isNotNull,
    isNull,
    lte,
    ne,
    or,
    type SQL,
} from 'drizzle-orm';
import {
    LOG_ACTOR_TYPES,
    LOG_OUTCOMES,
    LOG_SEVERITIES,
    LOG_STREAMS,
    type AlertGroup,
    type DomainBreakdownPoint,
    type LogActorType,
    type LogDomain,
    type LogEnvironmentFilter,
    type LogFilter,
    type LoggingStats,
    type LoggingTrendPoint,
    type LogOutcome,
    type LogSeverity,
    type LogStream,
    type PendingSignup,
    type SystemLog,
    type SystemLogDiff,
} from '@salvemundi/validations';
import { safeConsoleError } from '@/server/utils/logger';

export type { SystemLog };

type JsonMap = { [key: string]: unknown };

const { system_logs, transactions } = schema;

const DEFAULT_TREND_DAYS = 7;
const ALERT_SCAN_LIMIT = 2000;
const OVERVIEW_SCAN_LIMIT = 10000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
    return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function isAsciiDigits(value: string): boolean {
    if (!value) return false;
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code < 48 || code > 57) return false;
    }
    return true;
}

function normalizeIsoUtcSuffix(isoTimestamp: string): string {
    if (isoTimestamp.endsWith('Z') || isoTimestamp.endsWith('z')) {
        return isoTimestamp;
    }
    const tIndex = isoTimestamp.indexOf('T');
    if (tIndex < 0) return isoTimestamp;
    const timePart = isoTimestamp.slice(tIndex + 1);
    const sepIdx = Math.max(timePart.lastIndexOf('+'), timePart.lastIndexOf('-'));
    if (sepIdx < 0) return `${isoTimestamp}Z`;
    const offset = timePart.slice(sepIdx + 1);
    if (offset.length === 2 && isAsciiDigits(offset)) {
        return `${isoTimestamp}:00`;
    }
    if (
        (offset.length === 4 && isAsciiDigits(offset)) ||
        (offset.length === 5 &&
            offset.charAt(2) === ':' &&
            isAsciiDigits(offset.slice(0, 2)) &&
            isAsciiDigits(offset.slice(3)))
    ) {
        return isoTimestamp;
    }
    return `${isoTimestamp}Z`;
}

function toUtcMs(ts: string): number {
    const trimmed = ts.trim();
    if (!trimmed) return Number.NaN;
    const withT = trimmed.includes(' ') && !trimmed.includes('T')
        ? trimmed.replace(' ', 'T')
        : trimmed;
    const normalized = withT.includes('T') ? normalizeIsoUtcSuffix(withT) : withT;
    return Date.parse(normalized);
}

const STREAM_SET = new Set<string>(LOG_STREAMS);
const SEVERITY_SET = new Set<string>(LOG_SEVERITIES);
const OUTCOME_SET = new Set<string>(LOG_OUTCOMES);
const ACTOR_TYPE_SET = new Set<string>(LOG_ACTOR_TYPES);

const isStructuredRow = and(isNotNull(system_logs.stream), isNotNull(system_logs.fingerprint));
const isAlertRow = and(eq(system_logs.stream, 'alert'), isNotNull(system_logs.fingerprint));
const isOpenAlertRow = and(isAlertRow, isNull(system_logs.acknowledged_at), isNull(system_logs.resolved_at));

export interface AlertGroupOptions {
    environment?: LogEnvironmentFilter;
    includeResolved?: boolean;
    domain?: LogDomain;
    severity?: LogSeverity;
    search?: string;
    limit?: number;
}

export type OverviewRange = '24h' | '7d' | '14d' | '30d';

function isPlainRecord(val: unknown): val is JsonMap {
    return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function escapeLike(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function normalizePayload(val: unknown): JsonMap | null {
    if (val === null || val === undefined) {
        return null;
    }
    if (typeof val === 'string') {
        try {
            const parsed: unknown = JSON.parse(val);
            if (Array.isArray(parsed)) {
                return { items: parsed };
            }
            if (isPlainRecord(parsed)) {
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
    if (!isPlainRecord(val)) {
        return { raw: val };
    }
    return val;
}

function normalizeDiff(val: unknown): SystemLogDiff | null {
    if (!isPlainRecord(val)) return null;
    const before = isPlainRecord(val.before) ? val.before : undefined;
    const after = isPlainRecord(val.after) ? val.after : undefined;
    if (!before && !after) return null;
    return { before, after };
}

function asStream(val: string | null | undefined): LogStream | null {
    return val && STREAM_SET.has(val) ? (val as LogStream) : null;
}

function asDomain(val: string | null | undefined): LogDomain | null {
    const trimmed = val?.trim();
    return trimmed && trimmed.length <= 64 ? (trimmed as LogDomain) : null;
}

function asSeverity(val: string | null | undefined): LogSeverity | null {
    return val && SEVERITY_SET.has(val) ? (val as LogSeverity) : null;
}

function asOutcome(val: string | null | undefined): LogOutcome | null {
    return val && OUTCOME_SET.has(val) ? (val as LogOutcome) : null;
}

function asActorType(val: string | null | undefined): LogActorType | null {
    return val && ACTOR_TYPE_SET.has(val) ? (val as LogActorType) : null;
}

function severityRank(severity: LogSeverity | null | undefined): number {
    switch (severity) {
        case 'critical':
            return 4;
        case 'error':
            return 3;
        case 'warning':
            return 2;
        case 'info':
            return 1;
        case 'debug':
            return 0;
        default:
            return 3;
    }
}

function normalizeFromIso(from: string): string {
    return from.length === 10 ? `${from}T00:00:00.000Z` : from;
}

function normalizeToIso(to: string): string {
    return to.length === 10 ? `${to}T23:59:59.999Z` : to;
}

function formatReadableErrorText(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
        return trimmed;
    }
    try {
        const parsed: unknown = JSON.parse(trimmed);
        if (!isPlainRecord(parsed)) return trimmed;
        const message = typeof parsed.message === 'string' ? parsed.message.trim() : '';
        const errorLabel = typeof parsed.error === 'string' ? parsed.error.trim() : '';
        const statusCode =
            typeof parsed.statusCode === 'number' || typeof parsed.statusCode === 'string'
                ? String(parsed.statusCode)
                : '';
        if (message) {
            const prefix = [statusCode, errorLabel].filter(Boolean).join(' ');
            return prefix ? `${prefix}: ${message}` : message;
        }
    } catch {
        // Keep original text if not valid JSON
    }
    return trimmed;
}

export function mapDbRowToSystemLog(row: typeof system_logs.$inferSelect): SystemLog {
    return {
        id: row.id,
        type: row.type,
        status: row.status,
        payload: normalizePayload(row.payload),
        created_at: row.created_at ? String(row.created_at) : new Date().toISOString(),
        acknowledged_at: row.acknowledged_at ?? null,
        environment: row.environment ?? null,
        stream: asStream(row.stream),
        domain: asDomain(row.domain),
        action: row.action ?? null,
        severity: asSeverity(row.severity),
        outcome: asOutcome(row.outcome),
        actor_type: asActorType(row.actor_type),
        actor_id: row.actor_id ?? null,
        actor_label: row.actor_label ?? null,
        impersonated_by_id: row.impersonated_by_id ?? null,
        impersonated_by_label: row.impersonated_by_label ?? null,
        resource_type: row.resource_type ?? null,
        resource_id: row.resource_id ?? null,
        resource_label: row.resource_label ?? null,
        summary: row.summary ? formatReadableErrorText(row.summary) : null,
        fingerprint: row.fingerprint ?? null,
        diff: normalizeDiff(row.diff),
        metadata: isPlainRecord(row.metadata) ? row.metadata : null,
        resolved_at: row.resolved_at ?? null,
        resolved_by: row.resolved_by ?? null,
        resolution_note: row.resolution_note ?? null,
    };
}

function buildEnvironmentCondition(environment: LogEnvironmentFilter = 'prod'): SQL | undefined {
    if (environment === 'all') {
        return undefined;
    }
    return eq(system_logs.environment, environment);
}

function buildLogConditions(filter: LogFilter): SQL | undefined {
    const conditions: (SQL | undefined)[] = [
        isStructuredRow,
        buildEnvironmentCondition(filter.environment ?? 'prod'),
    ];

    if (filter.stream) {
        conditions.push(eq(system_logs.stream, filter.stream));
    }

    if (filter.domain) conditions.push(eq(system_logs.domain, filter.domain));
    if (filter.severity) conditions.push(eq(system_logs.severity, filter.severity));
    if (filter.outcome) conditions.push(eq(system_logs.outcome, filter.outcome));
    if (filter.onlyOpenAlerts) conditions.push(isOpenAlertRow);

    if (filter.actor) {
        const trimmedActor = filter.actor.trim();
        if (trimmedActor.length > 0) {
            const pattern = `%${escapeLike(trimmedActor)}%`;
            conditions.push(
                or(
                    eq(system_logs.actor_id, trimmedActor),
                    ilike(system_logs.actor_label, pattern),
                    eq(system_logs.impersonated_by_id, trimmedActor),
                    ilike(system_logs.impersonated_by_label, pattern)
                )
            );
        }
    }

    if (filter.search) {
        const trimmedSearch = filter.search.trim();
        if (trimmedSearch.length > 0) {
            const pattern = `%${escapeLike(trimmedSearch)}%`;
            conditions.push(
                or(
                    ilike(system_logs.summary, pattern),
                    ilike(system_logs.action, pattern),
                    ilike(system_logs.type, pattern),
                    ilike(system_logs.actor_label, pattern),
                    ilike(system_logs.resource_label, pattern),
                    ilike(system_logs.impersonated_by_label, pattern),
                    ilike(system_logs.fingerprint, pattern)
                )
            );
        }
    }

    if (filter.from) {
        conditions.push(gte(system_logs.created_at, normalizeFromIso(filter.from)));
    }
    if (filter.to) {
        conditions.push(lte(system_logs.created_at, normalizeToIso(filter.to)));
    }

    const active = conditions.filter((c): c is SQL => c !== undefined);
    return active.length > 0 ? and(...active) : undefined;
}

export async function getPendingSignupsInternal(): Promise<PendingSignup[]> {
    try {
        const rows = await db.select({
            mollie_id: transactions.mollie_id,
            created_at: transactions.created_at,
            email: transactions.email,
            first_name: transactions.first_name,
            last_name: transactions.last_name,
            product_name: transactions.product_name,
            amount: transactions.amount,
            payment_status: transactions.payment_status,
            user_id: transactions.user_id,
        }).from(transactions)
            .where(
                and(
                    eq(transactions.product_type, 'membership'),
                    eq(transactions.payment_status, 'paid'),
                    eq(transactions.approval_status, 'pending')
                )
            )
            .orderBy(desc(transactions.created_at));

        return rows.map((s) => ({
            id: s.mollie_id || '',
            created_at: s.created_at ? String(s.created_at) : new Date().toISOString(),
            email: s.email || '',
            first_name: s.first_name || '',
            last_name: s.last_name || '',
            product_name: s.product_name || '',
            amount: Number(s.amount ?? 0),
            approval_status: 'pending' as const,
            payment_status: s.payment_status || 'paid',
            type: s.user_id ? 'membership_renewal' as const : 'membership_new' as const,
        }));
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getPendingSignupsInternal] ', error);
        throw error;
    }
}

export async function getStructuredLogsInternal(
    filter: LogFilter
): Promise<{ logs: SystemLog[]; totalCount: number; hasMore: boolean }> {
    try {
        const where = buildLogConditions(filter);
        const [rows, countRows] = await Promise.all([
            db.select()
                .from(system_logs)
                .where(where)
                .orderBy(desc(system_logs.created_at))
                .limit(filter.limit)
                .offset(filter.offset),
            db.select({ total: count() }).from(system_logs).where(where),
        ]);

        const logs = rows.map(mapDbRowToSystemLog);
        const totalCount = Number(countRows[0]?.total ?? 0);
        return {
            logs,
            totalCount,
            hasMore: filter.offset + logs.length < totalCount,
        };
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getStructuredLogsInternal] ', error);
        throw error;
    }
}

export async function getSystemLogByIdInternal(id: string): Promise<SystemLog | null> {
    try {
        const trimmedId = id.trim();
        if (!isUuid(trimmedId)) return null;
        const rows = await db.select().from(system_logs).where(eq(system_logs.id, trimmedId)).limit(1);
        return rows[0] ? mapDbRowToSystemLog(rows[0]) : null;
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getSystemLogByIdInternal] ', error);
        throw error;
    }
}

export async function getLogCorrelationsInternal(
    id: string,
    fingerprint?: string | null
): Promise<SystemLog[]> {
    try {
        const trimmedId = id.trim();
        const hasValidId = isUuid(trimmedId);
        const target = hasValidId
            ? (await db.select().from(system_logs).where(eq(system_logs.id, trimmedId)).limit(1)).at(0)
            : undefined;
        const fp = fingerprint?.trim() || target?.fingerprint || null;

        const matchers: SQL[] = [];
        if (fp) {
            matchers.push(eq(system_logs.fingerprint, fp));
        }
        if (target?.resource_type && target.resource_id) {
            const resCond = and(
                eq(system_logs.resource_type, target.resource_type),
                eq(system_logs.resource_id, target.resource_id)
            );
            if (resCond) matchers.push(resCond);
        }
        if (target?.actor_id && target.created_at) {
            const baseMs = toUtcMs(target.created_at);
            if (Number.isFinite(baseMs)) {
                const windowMs = 15 * 60 * 1000;
                const actorCond = and(
                    eq(system_logs.actor_id, target.actor_id),
                    gte(system_logs.created_at, new Date(baseMs - windowMs).toISOString()),
                    lte(system_logs.created_at, new Date(baseMs + windowMs).toISOString())
                );
                if (actorCond) matchers.push(actorCond);
            }
        }

        if (matchers.length === 0) return [];

        const orCondition = matchers.length === 1 ? matchers[0] : or(...matchers);
        const whereCondition = hasValidId ? and(ne(system_logs.id, trimmedId), orCondition) : orCondition;

        const rows = await db.select()
            .from(system_logs)
            .where(whereCondition)
            .orderBy(desc(system_logs.created_at))
            .limit(hasValidId ? 25 : 26);

        const filtered = trimmedId && !hasValidId
            ? rows.filter((row) => row.id !== trimmedId).slice(0, 25)
            : rows;

        return filtered.map(mapDbRowToSystemLog);
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getLogCorrelationsInternal] ', error);
        throw error;
    }
}

export async function getCorrelatedLogsInternal(fingerprint: string, limit: number = 20): Promise<SystemLog[]> {
    try {
        const rows = await db.select()
            .from(system_logs)
            .where(eq(system_logs.fingerprint, fingerprint))
            .orderBy(desc(system_logs.created_at))
            .limit(limit);
        return rows.map(mapDbRowToSystemLog);
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getCorrelatedLogsInternal] ', error);
        throw error;
    }
}

export async function getGroupedAlertsInternal(options: AlertGroupOptions = {}): Promise<AlertGroup[]> {
    try {
        const rawLimit = options.limit ?? 100;
        const limit = Number.isFinite(rawLimit) ? Math.max(0, Math.min(1000, Math.trunc(rawLimit))) : 100;
        if (limit === 0) return [];

        const conditions: (SQL | undefined)[] = [
            isAlertRow,
            buildEnvironmentCondition(options.environment ?? 'prod'),
        ];
        if (!options.includeResolved) {
            conditions.push(isNull(system_logs.resolved_at));
        }
        if (options.domain) {
            conditions.push(eq(system_logs.domain, options.domain));
        }
        if (options.severity) {
            conditions.push(eq(system_logs.severity, options.severity));
        }
        if (options.search) {
            const trimmed = options.search.trim();
            if (trimmed.length > 0) {
                const pattern = `%${escapeLike(trimmed)}%`;
                conditions.push(
                    or(
                        ilike(system_logs.summary, pattern),
                        ilike(system_logs.action, pattern),
                        ilike(system_logs.resource_label, pattern),
                        ilike(system_logs.type, pattern)
                    )
                );
            }
        }

        const active = conditions.filter((c): c is SQL => c !== undefined);
        const rows = await db.select()
            .from(system_logs)
            .where(and(...active))
            .orderBy(desc(system_logs.created_at))
            .limit(ALERT_SCAN_LIMIT);

        const grouped = new Map<string, (typeof rows)>();
        for (const row of rows) {
            const key = row.fingerprint || row.id;
            const bucket = grouped.get(key);
            if (bucket) {
                bucket.push(row);
            } else {
                grouped.set(key, [row]);
            }
        }

        const groups: AlertGroup[] = [];
        for (const [key, bucket] of grouped) {
            const latest = bucket[0];
            const mappedLatest = mapDbRowToSystemLog(latest);
            let firstSeen = latest.created_at ?? '';
            let lastSeen = latest.created_at ?? '';
            let firstMs = firstSeen ? toUtcMs(firstSeen) : Number.NaN;
            let lastMs = lastSeen ? toUtcMs(lastSeen) : Number.NaN;
            for (const row of bucket) {
                const ts = row.created_at ?? '';
                if (!ts) continue;
                const tsMs = toUtcMs(ts);
                const isEarlier = Number.isFinite(tsMs) && Number.isFinite(firstMs)
                    ? tsMs < firstMs
                    : ts < firstSeen;
                if (!firstSeen || isEarlier) {
                    firstSeen = ts;
                    firstMs = tsMs;
                }
                const isLater = Number.isFinite(tsMs) && Number.isFinite(lastMs)
                    ? tsMs > lastMs
                    : ts > lastSeen;
                if (!lastSeen || isLater) {
                    lastSeen = ts;
                    lastMs = tsMs;
                }
            }

            const unresolved = bucket.some((r) => !r.resolved_at);
            if (!unresolved && !options.includeResolved) continue;

            const unacknowledged = bucket.some((r) => !r.acknowledged_at && !r.resolved_at);
            const resolvedRow = bucket.find((r) => Boolean(r.resolved_at));
            const ackedRow = bucket.find((r) => Boolean(r.acknowledged_at));

            groups.push({
                fingerprint: key,
                action: mappedLatest.action ?? null,
                domain: mappedLatest.domain ?? null,
                severity: mappedLatest.severity ?? null,
                summary: mappedLatest.summary ?? null,
                count: bucket.length,
                firstSeen,
                lastSeen,
                acknowledgedAt: unacknowledged ? null : (ackedRow?.acknowledged_at ?? null),
                resolvedAt: unresolved ? null : (resolvedRow?.resolved_at ?? null),
                resolvedBy: unresolved ? null : (resolvedRow?.resolved_by ?? null),
                resolutionNote: unresolved ? null : (resolvedRow?.resolution_note ?? null),
                sampleLogId: latest.id,
                latestStatus: latest.status,
                resourceType: mappedLatest.resource_type ?? null,
                resourceId: mappedLatest.resource_id ?? null,
                resourceLabel: mappedLatest.resource_label ?? null,
                actorLabel: mappedLatest.actor_label ?? null,
            });
        }

        const rank = (g: AlertGroup): number => {
            if (g.resolvedAt) return 0;
            return (g.acknowledgedAt ? 0 : 100) + severityRank(g.severity);
        };
        groups.sort((a, b) => {
            const rankDiff = rank(b) - rank(a);
            if (rankDiff !== 0) return rankDiff;
            const aMs = toUtcMs(a.lastSeen);
            const bMs = toUtcMs(b.lastSeen);
            if (Number.isFinite(aMs) && Number.isFinite(bMs)) {
                return bMs - aMs;
            }
            return b.lastSeen.localeCompare(a.lastSeen);
        });

        return groups.slice(0, limit);
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getGroupedAlertsInternal] ', error);
        throw error;
    }
}

export async function getAlertGroupsInternal(
    options: AlertGroupOptions = {}
): Promise<{ groups: AlertGroup[]; openCount: number }> {
    const groups = await getGroupedAlertsInternal(options);
    const openCount = groups.filter((g) => !g.acknowledgedAt && !g.resolvedAt).length;
    return { groups, openCount };
}

function buildDayKeys(now: Date, days: number): string[] {
    const keys: string[] = [];
    const dayMs = 86_400_000;
    for (let i = days - 1; i >= 0; i--) {
        keys.push(new Date(now.getTime() - i * dayMs).toISOString().slice(0, 10));
    }
    return keys;
}

export async function getLoggingOverviewInternal(
    range: OverviewRange = '7d',
    environment: LogEnvironmentFilter = 'prod'
): Promise<LoggingStats> {
    try {
        const now = new Date();
        const dayMs = 86_400_000;
        const since24hMs = now.getTime() - dayMs;
        const rangeDays =
            range === '24h' ? 1 : range === '14d' ? 14 : range === '30d' ? 30 : DEFAULT_TREND_DAYS;
        const sinceRange = new Date(now.getTime() - rangeDays * dayMs).toISOString();
        const envCondition = buildEnvironmentCondition(environment);

        const [pendingRows, openAlertRows, windowRows, syncRows] = await Promise.all([
            db.select({ total: count() }).from(transactions).where(
                and(
                    eq(transactions.product_type, 'membership'),
                    eq(transactions.payment_status, 'paid'),
                    eq(transactions.approval_status, 'pending')
                )
            ),
            db.select({
                id: system_logs.id,
                severity: system_logs.severity,
            }).from(system_logs).where(envCondition ? and(isOpenAlertRow, envCondition) : isOpenAlertRow),
            db.select({
                stream: system_logs.stream,
                domain: system_logs.domain,
                severity: system_logs.severity,
                outcome: system_logs.outcome,
                status: system_logs.status,
                created_at: system_logs.created_at,
            }).from(system_logs)
                .where(
                    envCondition
                        ? and(isStructuredRow, envCondition, gte(system_logs.created_at, sinceRange))
                        : and(isStructuredRow, gte(system_logs.created_at, sinceRange))
                )
                .orderBy(desc(system_logs.created_at))
                .limit(OVERVIEW_SCAN_LIMIT),
            db.select({
                created_at: system_logs.created_at,
                action: system_logs.action,
                status: system_logs.status,
                severity: system_logs.severity,
            }).from(system_logs)
                .where(
                    and(
                        isStructuredRow,
                        ...(envCondition ? [envCondition] : []),
                        or(
                            inArray(system_logs.action, ['sync.job.completed', 'sync.job.failed']),
                            and(eq(system_logs.domain, 'sync'), eq(system_logs.stream, 'health'))
                        )
                    )
                )
                .orderBy(desc(system_logs.created_at))
                .limit(1),
        ]);

        const openAlertsCount = openAlertRows.length;
        const criticalAlertsCount = openAlertRows.filter((r) => r.severity === 'critical').length;
        const pendingSignupsCount = Number(pendingRows[0]?.total ?? 0);

        const trendMap = new Map<string, LoggingTrendPoint>(
            buildDayKeys(now, rangeDays).map((date) => [
                date,
                { date, alerts: 0, audit: 0, health: 0, telemetry: 0, errors: 0 },
            ])
        );
        const domainMap = new Map<string, DomainBreakdownPoint>();

        let beheerActions24h = 0;
        let errors24h = 0;

        for (const row of windowRows) {
            const createdAt = row.created_at ? String(row.created_at) : '';
            const createdMs = createdAt ? toUtcMs(createdAt) : Number.NaN;
            const dayKey = Number.isFinite(createdMs)
                ? new Date(createdMs).toISOString().slice(0, 10)
                : createdAt.slice(0, 10);
            const isFailure =
                row.outcome === 'failure' ||
                row.severity === 'error' ||
                row.severity === 'critical';
            const isAudit = row.stream === 'audit';
            const isAlert = row.stream === 'alert';

            if (Number.isFinite(createdMs) && createdMs >= since24hMs) {
                if (isAudit) beheerActions24h += 1;
                if (isFailure || isAlert) errors24h += 1;
            }

            const trendPoint = trendMap.get(dayKey);
            if (trendPoint) {
                if (row.stream === 'alert') trendPoint.alerts += 1;
                else if (row.stream === 'audit') trendPoint.audit += 1;
                else if (row.stream === 'health') trendPoint.health += 1;
                else if (row.stream === 'telemetry') trendPoint.telemetry += 1;

                if (isFailure || isAlert) trendPoint.errors += 1;
            }

            const domKey = row.domain || 'systeem';
            const existingDomain = domainMap.get(domKey);
            if (existingDomain) {
                existingDomain.count += 1;
                if (isFailure || isAlert) existingDomain.errorCount += 1;
            } else {
                domainMap.set(domKey, {
                    domain: domKey,
                    count: 1,
                    errorCount: isFailure || isAlert ? 1 : 0,
                });
            }
        }

        const domainBreakdown = Array.from(domainMap.values()).sort((a, b) => b.count - a.count);

        const lastSync = syncRows.at(0);
        const lastSyncStatus: LoggingStats['lastSyncStatus'] = !lastSync
            ? 'unknown'
            : lastSync.action === 'sync.job.failed' ||
                lastSync.status === 'ERROR' ||
                lastSync.status === 'FAILED'
                ? 'failed'
                : lastSync.status === 'WARNING' || lastSync.severity === 'warning'
                    ? 'warning'
                    : 'success';

        return {
            openAlertsCount,
            criticalAlertsCount,
            beheerActions24h,
            errors24h,
            pendingSignupsCount,
            lastSyncStatus,
            lastSyncAt: lastSync?.created_at ?? null,
            trend: Array.from(trendMap.values()),
            domainBreakdown,
        };
    } catch (error: unknown) {
        safeConsoleError('[audit.queries.ts][getLoggingOverviewInternal] ', error);
        throw error;
    }
}

export interface AlertTarget {
    logId?: string;
    logIds?: string[];
    fingerprint?: string;
    fingerprints?: string[];
}

async function resolveTargetCondition(target: AlertTarget): Promise<SQL | null> {
    const validLogIds = new Set<string>();
    if (isUuid(target.logId)) {
        validLogIds.add(target.logId.trim());
    }
    for (const id of target.logIds ?? []) {
        if (isUuid(id)) {
            validLogIds.add(id.trim());
        }
    }

    const realFingerprints = new Set<string>();
    const rawFingerprints = [
        ...(target.fingerprint ? [target.fingerprint] : []),
        ...(target.fingerprints ?? []),
    ];
    for (const raw of rawFingerprints) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        if (isUuid(trimmed)) {
            validLogIds.add(trimmed);
            continue;
        }
        realFingerprints.add(trimmed);
    }

    if (realFingerprints.size === 0 && validLogIds.size === 1) {
        const onlyId = Array.from(validLogIds)[0];
        const rows = await db
            .select({ fingerprint: system_logs.fingerprint })
            .from(system_logs)
            .where(eq(system_logs.id, onlyId))
            .limit(1);
        const foundFp = rows.at(0)?.fingerprint?.trim();
        if (foundFp) {
            realFingerprints.add(foundFp);
        }
    }

    const matchers: SQL[] = [];
    if (realFingerprints.size > 0) {
        matchers.push(inArray(system_logs.fingerprint, Array.from(realFingerprints)));
    }
    if (validLogIds.size > 0) {
        matchers.push(inArray(system_logs.id, Array.from(validLogIds)));
    }

    if (matchers.length === 0) return null;
    return matchers.length === 1 ? matchers[0] : (or(...matchers) ?? null);
}

export async function acknowledgeAlertsInternal(target: AlertTarget): Promise<number> {
    const targetCond = await resolveTargetCondition(target);
    if (!targetCond) return 0;

    const nowIso = new Date().toISOString();
    const updated = await db.update(system_logs)
        .set({ acknowledged_at: nowIso })
        .where(and(targetCond, isNull(system_logs.acknowledged_at), isNull(system_logs.resolved_at)))
        .returning({ id: system_logs.id });

    return updated.length;
}

export async function resolveAlertsInternal(
    target: AlertTarget & {
        resolvedBy: string;
        resolutionNote?: string | null;
    }
): Promise<number> {
    const targetCond = await resolveTargetCondition(target);
    if (!targetCond) return 0;

    const nowIso = new Date().toISOString();

    await db.update(system_logs)
        .set({ acknowledged_at: nowIso })
        .where(and(targetCond, isNull(system_logs.acknowledged_at), isNull(system_logs.resolved_at)));

    const updated = await db.update(system_logs)
        .set({
            resolved_at: nowIso,
            resolved_by: target.resolvedBy,
            resolution_note: target.resolutionNote ?? null,
        })
        .where(and(targetCond, isNull(system_logs.resolved_at)))
        .returning({ id: system_logs.id });

    return updated.length;
}

export async function resolveAllOpenAlertsInternal(options: {
    domain?: LogDomain;
    severity?: LogSeverity;
    search?: string;
    resolvedBy: string;
    resolutionNote?: string | null;
}): Promise<number> {
    const conditions: (SQL | undefined)[] = [isAlertRow, isNull(system_logs.resolved_at)];
    if (options.domain) {
        conditions.push(eq(system_logs.domain, options.domain));
    }
    if (options.severity) {
        conditions.push(eq(system_logs.severity, options.severity));
    }
    if (options.search) {
        const trimmed = options.search.trim();
        if (trimmed.length > 0) {
            const pattern = `%${escapeLike(trimmed)}%`;
            conditions.push(
                or(
                    ilike(system_logs.summary, pattern),
                    ilike(system_logs.action, pattern),
                    ilike(system_logs.resource_label, pattern),
                    ilike(system_logs.type, pattern)
                )
            );
        }
    }

    const whereCond = and(...conditions.filter((c): c is SQL => c !== undefined));
    const nowIso = new Date().toISOString();

    await db.update(system_logs)
        .set({ acknowledged_at: nowIso })
        .where(and(whereCond, isNull(system_logs.acknowledged_at)));

    const updated = await db.update(system_logs)
        .set({
            resolved_at: nowIso,
            resolved_by: options.resolvedBy,
            resolution_note: options.resolutionNote ?? null,
        })
        .where(whereCond)
        .returning({ id: system_logs.id });

    return updated.length;
}
