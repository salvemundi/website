import { writeNdjsonLog } from '@salvemundi/logging/fastify';

/** Logt alleen de foutmelding (config-fouten bevatten uitsluitend veldnamen, nooit waarden). */
export function safeConsoleError(context: string, error?: unknown) {
    const message = error instanceof Error ? error.message : 'Onbekende fout';
    writeNdjsonLog({
        service: 'mcp-service',
        level: 'error',
        msg: `[${context}] ${message}`,
    });
}
