import 'server-only';

import {
    getEventDefinition,
    logEvent,
    type LogActor,
    type LogActorType,
    type LogDomain,
    type LogEventInput,
    type LogImpersonator,
    type LogOutcome,
    type LogResource,
    type LogSeverity,
    type LogStream,
} from '@salvemundi/logging';
import { db } from '@/lib/database/db';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { logInternalError } from '@/server/utils/logger';

export type AuditMap = { [key: string]: unknown };

export interface FrontendLogDiff {
    before: AuditMap;
    after: AuditMap;
}

export interface LogFrontendActionInput {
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
    before?: AuditMap | null;
    after?: AuditMap | null;
    diff?: FrontendLogDiff | null;
    metadata?: AuditMap | null;
    payload?: AuditMap | null;
    error?: unknown;
}

export async function logFrontendAction(input: LogFrontendActionInput): Promise<void> {
    try {
        const def = getEventDefinition(input.action);
        const effectiveStream = input.stream ?? def?.stream;

        let resolvedActor: LogActor | undefined = input.actor;
        let resolvedActorType: LogActorType | undefined = input.actorType ?? input.actor?.type;
        let resolvedActorId: string | null | undefined = input.actorId ?? input.actor?.id;
        let resolvedActorLabel: string | null | undefined = input.actorLabel ?? input.actor?.label;
        let resolvedImpersonator: LogImpersonator | null | undefined = input.impersonatedBy;
        let resolvedImpersonatorId: string | null | undefined = input.impersonatedById ?? input.impersonatedBy?.id;
        let resolvedImpersonatorLabel: string | null | undefined = input.impersonatedByLabel ?? input.impersonatedBy?.label;

        const hasExplicitActor = Boolean(input.actor || input.actorId || input.actorType);

        if (!hasExplicitActor) {
            const session = await getEnrichedSession().catch(() => null);
            if (!session) {
                if (effectiveStream !== 'alert') {
                    logInternalError(
                        `[audit-logger.ts][logFrontendAction] Skipped non-alert action ${input.action}: no active session or explicit actor`
                    );
                    return;
                }
                resolvedActorType = 'system';
                resolvedActorId = null;
                resolvedActorLabel = 'Systeem';
            } else {
                const user = session.user;
                const userLabel =
                    `${user.first_name || ''} ${user.last_name || ''}`.trim() ||
                    user.name ||
                    user.email;

                resolvedActor = {
                    type: 'user',
                    id: user.id,
                    label: userLabel,
                };
                resolvedActorType = 'user';
                resolvedActorId = user.id;
                resolvedActorLabel = userLabel;

                if (session.impersonatedBy) {
                    resolvedImpersonator = {
                        id: session.impersonatedBy.id,
                        label: session.impersonatedBy.name,
                    };
                    resolvedImpersonatorId = session.impersonatedBy.id;
                    resolvedImpersonatorLabel = session.impersonatedBy.name;
                }
            }
        } else if (!resolvedActorType && input.actor) {
            resolvedActorType = 'user';
        }

        const eventInput: LogEventInput = {
            ...input,
            actor: resolvedActor,
            actorType: resolvedActorType,
            actorId: resolvedActorId,
            actorLabel: resolvedActorLabel,
            impersonatedBy: resolvedImpersonator,
            impersonatedById: resolvedImpersonatorId,
            impersonatedByLabel: resolvedImpersonatorLabel,
        };

        await logEvent(eventInput, db);
    } catch (error: unknown) {
        logInternalError(`[audit-logger.ts][logFrontendAction] Failed to log ${input.action}`, error);
    }
}
