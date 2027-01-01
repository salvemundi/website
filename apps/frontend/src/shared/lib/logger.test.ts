import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runWithCorrelationId, writeNdjsonLog } from '@salvemundi/logging';
import { logInfo, registerServerLogWriter, safeConsoleError } from './logger';

interface ParsedNdjsonLine {
    ts?: string;
    level?: string;
    service?: string;
    correlationId?: string;
    msg?: string;
    meta?: { paymentId?: string };
}

void describe('shared/lib/logger server NDJSON output', () => {
    void it('emits sanitized NDJSON with correlationId when server log writer is registered', () => {
        const lines: string[] = [];
        const origStdoutWrite = process.stdout.write.bind(process.stdout);
        const origStderrWrite = process.stderr.write.bind(process.stderr);

        process.stdout.write = ((chunk: string | Uint8Array): boolean => {
            lines.push(String(chunk));
            return true;
        }) as typeof process.stdout.write;
        process.stderr.write = ((chunk: string | Uint8Array): boolean => {
            lines.push(String(chunk));
            return true;
        }) as typeof process.stderr.write;

        try {
            registerServerLogWriter((level, msg, meta) => {
                writeNdjsonLog({ service: 'frontend', level, msg, meta });
            });

            runWithCorrelationId('frontend-corr-123', () => {
                logInfo('Checkout gestart voor lid@salvemundi.nl', { paymentId: 'tr_999' });
                safeConsoleError('[FinanceApiClient.ts][requestPayment]', new Error('Bearer secret-tok'));
            });
        } finally {
            process.stdout.write = origStdoutWrite;
            process.stderr.write = origStderrWrite;
        }

        assert.equal(lines.length, 2);

        const infoRecord = JSON.parse(lines[0] ?? '') as ParsedNdjsonLine;
        assert.equal(infoRecord.service, 'frontend');
        assert.equal(infoRecord.level, 'info');
        assert.equal(infoRecord.correlationId, 'frontend-corr-123');
        assert.equal(infoRecord.msg, 'Checkout gestart voor [MASKED_EMAIL]');
        assert.deepEqual(infoRecord.meta, { paymentId: 'tr_999' });
        assert.equal(typeof infoRecord.ts, 'string');

        const errRecord = JSON.parse(lines[1] ?? '') as ParsedNdjsonLine;
        assert.equal(errRecord.service, 'frontend');
        assert.equal(errRecord.level, 'error');
        assert.equal(errRecord.correlationId, 'frontend-corr-123');
        assert.equal(String(errRecord.msg).includes('[REDACTED_BEARER]'), true);
    });
});
