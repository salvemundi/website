import { describe, expect, it } from 'bun:test';
import {
    ErrorTelemetryDispatcher,
    isErrorTelemetryEnabled,
} from '../apps/frontend/src/server/utils/error-telemetry';

describe('isErrorTelemetryEnabled', () => {
    it('enables telemetry strictly when NODE_ENV is production and ENV_NAME is prod', () => {
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'development' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'test' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'production' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'production', ENV_NAME: 'acc' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'production', ENV_NAME: 'acceptance' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'production', ENV_NAME: 'dev' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'production', ENV_NAME: 'productie' })).toBe(false);
        expect(isErrorTelemetryEnabled({ NODE_ENV: 'production', ENV_NAME: 'prod' })).toBe(true);
    });

    it('honors explicit ENABLE_ERROR_TELEMETRY overrides', () => {
        expect(
            isErrorTelemetryEnabled({
                NODE_ENV: 'development',
                ENABLE_ERROR_TELEMETRY: 'true',
            })
        ).toBe(true);
        expect(
            isErrorTelemetryEnabled({
                NODE_ENV: 'production',
                ENV_NAME: 'acc',
                ENABLE_ERROR_TELEMETRY: 'true',
            })
        ).toBe(true);
        expect(
            isErrorTelemetryEnabled({
                NODE_ENV: 'production',
                ENV_NAME: 'prod',
                ENABLE_ERROR_TELEMETRY: 'false',
            })
        ).toBe(false);
    });
});

describe('ErrorTelemetryDispatcher', () => {
    it('deduplicates identical fingerprints within the 5-minute window and allows them afterwards', async () => {
        let nowMs = 1_000_000;
        const written: string[] = [];
        const dispatcher = new ErrorTelemetryDispatcher({
            dedupeWindowMs: 5 * 60_000,
            now: () => nowMs,
            env: { NODE_ENV: 'production', ENV_NAME: 'prod' },
            writeEvent: async (input) => {
                written.push(input.action);
                return true;
            },
        });

        const payload = {
            action: 'systeem.server.console_error',
            domain: 'systeem',
            resourceId: 'auth-utils.ts',
            errorMessage: 'Session lookup failed',
        };

        expect(await dispatcher.dispatch(payload)).toBe(true);
        expect(await dispatcher.dispatch(payload)).toBe(false);

        nowMs += 4 * 60_000;
        expect(await dispatcher.dispatch(payload)).toBe(false);

        nowMs += 60_001;
        expect(await dispatcher.dispatch(payload)).toBe(true);
        expect(written).toHaveLength(2);
    });

    it('does not suppress a fingerprint when the DB write fails', async () => {
        let shouldSucceed = false;
        let attempts = 0;
        const dispatcher = new ErrorTelemetryDispatcher({
            dedupeWindowMs: 5 * 60_000,
            env: { NODE_ENV: 'production', ENV_NAME: 'prod' },
            writeEvent: async () => {
                attempts += 1;
                return shouldSucceed;
            },
            writeFallback: () => undefined,
        });

        const payload = {
            action: 'systeem.server.console_error',
            domain: 'systeem',
            resourceId: 'db.ts',
            errorMessage: 'Transient DB blip',
        };

        expect(await dispatcher.dispatch(payload)).toBe(false);
        shouldSucceed = true;
        expect(await dispatcher.dispatch(payload)).toBe(true);
        expect(attempts).toBe(2);
    });

    it('enforces max in-flight concurrency limit', async () => {
        const resolvers: Array<() => void> = [];
        const dispatcher = new ErrorTelemetryDispatcher({
            maxInFlight: 3,
            env: { NODE_ENV: 'production', ENV_NAME: 'prod' },
            writeEvent: () =>
                new Promise<boolean>((resolve) => {
                    resolvers.push(() => resolve(true));
                }),
        });

        const p1 = dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'alpha timeout' });
        const p2 = dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'beta disconnect' });
        const p3 = dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'gamma overflow' });
        const p4 = dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'delta rejected' });

        expect(await p4).toBe(false);
        expect(dispatcher.getSnapshot().inFlight).toBe(3);

        for (const release of resolvers) {
            release();
        }
        expect(await Promise.all([p1, p2, p3])).toEqual([true, true, true]);
        expect(dispatcher.getSnapshot().inFlight).toBe(0);
    });

    it('opens the DB circuit breaker after consecutive failures and recovers via half-open probe', async () => {
        let nowMs = 5_000_000;
        let shouldSucceed = false;
        const fallbackLines: string[] = [];
        let writeCalls = 0;

        const dispatcher = new ErrorTelemetryDispatcher({
            circuitFailureThreshold: 3,
            circuitCooldownMs: 60_000,
            now: () => nowMs,
            env: { NODE_ENV: 'production', ENV_NAME: 'prod' },
            writeEvent: async () => {
                writeCalls += 1;
                return shouldSucceed;
            },
            writeFallback: (line) => {
                fallbackLines.push(line);
            },
        });

        expect(await dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'postgres refused' })).toBe(false);
        expect(await dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'postgres timeout' })).toBe(false);
        expect(await dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'postgres reset' })).toBe(false);
        expect(dispatcher.getSnapshot().circuitState).toBe('open');
        expect(writeCalls).toBe(3);
        expect(fallbackLines).toHaveLength(3);

        // Dropped while circuit is open
        expect(await dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'postgres busy' })).toBe(false);
        expect(writeCalls).toBe(3);

        // Cooldown expires -> half-open probe succeeds -> closed
        nowMs += 60_001;
        shouldSucceed = true;
        expect(await dispatcher.dispatch({ action: 'systeem.server.console_error', errorMessage: 'postgres recovered' })).toBe(true);
        expect(dispatcher.getSnapshot().circuitState).toBe('closed');
        expect(writeCalls).toBe(4);
    });

    it('blocks recursive re-entrant writes from inside writeEvent', async () => {
        let nestedResult: boolean | null = null;
        let writeCalls = 0;

        const dispatcher = new ErrorTelemetryDispatcher({
            env: { NODE_ENV: 'production', ENV_NAME: 'prod' },
            writeEvent: async () => {
                writeCalls += 1;
                nestedResult = await dispatcher.dispatch({
                    action: 'systeem.server.console_error',
                    errorMessage: 'nested-error',
                });
                return true;
            },
        });

        expect(
            await dispatcher.dispatch({
                action: 'systeem.server.console_error',
                errorMessage: 'outer-error',
            })
        ).toBe(true);
        expect(nestedResult).toBe(false);
        expect(writeCalls).toBe(1);
    });
});
