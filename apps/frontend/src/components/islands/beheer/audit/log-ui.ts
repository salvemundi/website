import { formatDomainLabel, LOG_DOMAINS } from '@salvemundi/logging/constants';
import { LOG_SEVERITIES, type LogSeverity, type SystemLog } from '@salvemundi/validations';

export function buildDomainOptions(
    extraDomains?: Iterable<string | null | undefined>,
): Array<{ value: string; label: string }> {
    const slugs = new Set<string>(LOG_DOMAINS);
    if (extraDomains) {
        for (const raw of extraDomains) {
            const trimmed = raw?.trim().toLowerCase();
            if (trimmed) {
                slugs.add(trimmed);
            }
        }
    }
    return Array.from(slugs)
        .map((value) => ({ value, label: formatDomainLabel(value) }))
        .sort((a, b) => a.label.localeCompare(b.label, 'nl'));
}

export function severityLabel(severity: LogSeverity): string {
    switch (severity) {
        case 'debug':
            return 'Debug';
        case 'info':
            return 'Info';
        case 'warning':
            return 'Waarschuwing';
        case 'error':
            return 'Fout';
        case 'critical':
            return 'Kritiek';
    }
}

export function streamLabel(stream: string): string {
    switch (stream) {
        case 'alert':
            return 'Melding';
        case 'audit':
            return 'Audit';
        case 'health':
            return 'Health';
        case 'telemetry':
            return 'Telemetrie';
        default:
            return stream;
    }
}

export const SEVERITY_OPTIONS = LOG_SEVERITIES.map((value) => ({ value, label: severityLabel(value) }));

export function severityColor(severity: LogSeverity): string {
    switch (severity) {
        case 'critical':
        case 'error':
            return 'error';
        case 'warning':
            return 'accent';
        case 'debug':
            return 'lightPurple';
        case 'info':
            return 'brand';
    }
}

export function resolveSeverity(log: Pick<SystemLog, 'severity' | 'status'>): LogSeverity {
    if (log.severity) return log.severity;
    if (log.status === 'ERROR' || log.status === 'FAILED') return 'error';
    if (log.status === 'WARNING') return 'warning';
    return 'info';
}

export function resolveDomainLabel(domain: string | null | undefined): string {
    return formatDomainLabel(domain);
}

export function resolveActor(log: Pick<SystemLog, 'actor_label'>): string {
    return log.actor_label || 'Systeem';
}

export function resolveSummary(log: Pick<SystemLog, 'summary' | 'type'>): string {
    return log.summary ?? log.type;
}

export function formatDiffValue(value: unknown): string {
    if (value === undefined || value === null) return '—';
    if (typeof value === 'string') return value;
    return JSON.stringify(value);
}

export function envBadgeColor(env: string): string {
    if (env === 'productie' || env === 'prod') return 'error';
    if (env === 'acceptatie' || env === 'acc') return 'accent';
    return 'brand';
}

export function outcomeLabel(outcome: string | null | undefined): string | null {
    if (!outcome) return null;
    if (outcome === 'success') return 'Geslaagd';
    if (outcome === 'failure') return 'Mislukt';
    return outcome;
}
