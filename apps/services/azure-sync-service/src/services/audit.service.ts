import { db } from '@salvemundi/db';
import { createServiceLogger, redactString } from '@salvemundi/logging';
import { safeConsoleError } from '../utils/logger.js';

const syncLogger = createServiceLogger('azure-sync-service', { domain: 'sync' }, db);

export class AuditService {
    static async logMembershipRenewal(
        email: string,
        userId?: string,
        paymentId?: string,
        oldExpiry?: string | null,
        newExpiry?: string | null
    ): Promise<void> {
        try {
            await syncLogger.logEvent({
                action: 'sync.membership.renewed',
                resourceType: 'user',
                resourceId: userId ?? null,
                resourceLabel: userId || paymentId || null,
                before: { membership_expiry: oldExpiry ?? null },
                after: { membership_expiry: newExpiry ?? null },
                metadata: {
                    email,
                    user_id: userId ?? null,
                    payment_id: paymentId ?? null,
                    old_expiry: oldExpiry ?? null,
                    new_expiry: newExpiry ?? null,
                },
            });
        } catch (error: unknown) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[audit.service.ts][logMembershipRenewal] ', `Failed to log renewal: ${typedError.message}`);
        }
    }

    static async logMembershipProvisioning(
        email: string,
        firstName: string,
        lastName: string,
        paymentId?: string
    ): Promise<void> {
        try {
            const fullName = `${firstName} ${lastName}`.trim();
            const safeFullName = fullName ? redactString(fullName) : null;
            await syncLogger.logEvent({
                action: 'sync.membership.provisioned',
                resourceType: 'user',
                resourceId: paymentId ?? null,
                resourceLabel: safeFullName || paymentId || null,
                metadata: {
                    naam: fullName,
                    email,
                    payment_id: paymentId ?? null,
                },
            });
        } catch (error: unknown) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[audit.service.ts][logMembershipProvisioning] ', `Failed to log provisioning: ${typedError.message}`);
        }
    }

    static async logMembershipRenewalFailed(
        userId: string,
        paymentId: string | undefined,
        error: unknown,
        meta?: Record<string, unknown>
    ): Promise<void> {
        try {
            await syncLogger.error('sync.membership.renewal_failed', error, {
                resourceType: 'user',
                resourceId: userId,
                resourceLabel: userId,
                metadata: {
                    user_id: userId,
                    payment_id: paymentId ?? null,
                    ...(meta ?? {}),
                },
            });
        } catch (err: unknown) {
            const typedError = err instanceof Error ? err : new Error(String(err));
            safeConsoleError('[audit.service.ts][logMembershipRenewalFailed] ', `Failed to log renewal error: ${typedError.message}`);
        }
    }

    static async logEventProcessingFailed(
        eventId: string,
        error: unknown,
        meta?: Record<string, unknown>
    ): Promise<void> {
        try {
            await syncLogger.error('sync.event.processing_failed', error, {
                resourceType: 'sync_event',
                resourceId: eventId,
                resourceLabel: eventId,
                metadata: {
                    event_id: eventId,
                    ...(meta ?? {}),
                },
            });
        } catch (err: unknown) {
            const typedError = err instanceof Error ? err : new Error(String(err));
            safeConsoleError('[audit.service.ts][logEventProcessingFailed] ', `Failed to log event error: ${typedError.message}`);
        }
    }
}
