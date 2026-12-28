import { createServiceLogger } from '@salvemundi/logging';
import { db } from '@salvemundi/db';

const azureSyncLogger = createServiceLogger('azure-sync-service', { domain: 'azure_sync' }, db);

function toMeta(context?: unknown): Record<string, unknown> | undefined {
    if (context === undefined) return undefined;
    if (typeof context === 'object' && context !== null && !Array.isArray(context)) {
        return context as Record<string, unknown>;
    }
    return { context };
}

export function logInfo(message: string, context?: unknown): void {
    azureSyncLogger.logInfo(message, toMeta(context));
}

export function logWarn(message: string, context?: unknown): void {
    azureSyncLogger.logWarn(message, toMeta(context));
}

export function safeConsoleError(context: string, error?: unknown): void {
    azureSyncLogger.safeConsoleError(context, error);
}
