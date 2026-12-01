import { createServiceLogger, type DatabaseClient, type ServiceLogger } from '@salvemundi/logging';
import { db } from '@salvemundi/db';

export const financeLogger = createServiceLogger('finance-service', { domain: 'finance' }, db);

export function getFinanceLogger(targetDb?: DatabaseClient): ServiceLogger {
    if (!targetDb || targetDb === db) {
        return financeLogger;
    }
    return createServiceLogger('finance-service', { domain: 'finance' }, targetDb);
}

export function safeConsoleError(context: string, error?: unknown): void {
    financeLogger.safeConsoleError(context, error);
}
