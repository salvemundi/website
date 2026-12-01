import { createServiceLogger } from '@salvemundi/logging';
import { db } from '../services/db.js';

export const mailLogger = createServiceLogger('mail-service', { domain: 'mail' }, db);

export function safeConsoleError(context: string, error?: unknown): void {
    mailLogger.safeConsoleError(context, error);
}

export function safeConsoleLog(message: string): void;
export function safeConsoleLog(context: string, message: string): void;
export function safeConsoleLog(contextOrMessage: string, message?: string): void {
    if (message !== undefined) {
        mailLogger.logInfo(`[${contextOrMessage}] ${message}`);
    } else {
        mailLogger.logInfo(contextOrMessage);
    }
}
