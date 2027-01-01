import { describe, expect, it } from 'bun:test';
import {
  CORRELATION_ID_HEADER,
  createFastifyLoggerOptions,
  getCorrelationId,
  registerFastifyCorrelation,
  type FastifyCorrelationApp,
} from '../src/index';

describe('createFastifyLoggerOptions & registerFastifyCorrelation', () => {
  it('strips querystrings from req.url and validates incoming x-correlation-id in genReqId', () => {
    const opts = createFastifyLoggerOptions('finance-service');
    expect(opts.requestIdHeader).toBe(CORRELATION_ID_HEADER);
    expect(opts.logger).not.toBe(false);

    if (opts.logger !== false) {
      expect(opts.logger.base).toEqual({ service: 'finance-service' });
      const serialized = opts.logger.serializers.req({
        method: 'POST',
        url: '/api/finance/webhook/mollie?token=super-secret-webhook-token',
        ip: '10.0.0.5',
      });
      expect(serialized).toEqual({
        method: 'POST',
        url: '/api/finance/webhook/mollie',
        remoteAddress: '10.0.0.5',
      });
    }

    expect(
      opts.genReqId({ headers: { 'x-correlation-id': 'trace-abc-123' } })
    ).toBe('trace-abc-123');
    expect(
      opts.genReqId({ headers: { 'x-correlation-id': 'bad\r\nheader' } })
    ).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });

  it('registers onRequest hook that echoes x-correlation-id and binds AsyncLocalStorage across async continuations', async () => {
    let registeredHook:
      | ((
          req: { id: string },
          reply: { header: (name: string, value: string) => unknown },
          done: () => void
        ) => void)
      | undefined;

    const fakeApp: FastifyCorrelationApp = {
      addHook: (_name, hook) => {
        registeredHook = hook;
      },
    };

    registerFastifyCorrelation(fakeApp);
    expect(registeredHook).toBeDefined();

    const responseHeaders = new Map<string, string>();
    let observedInAsyncContinuation: string | undefined;

    await new Promise<void>((resolve) => {
      registeredHook?.(
        { id: 'fastify-corr-77' },
        {
          header: (name, value) => {
            responseHeaders.set(name, value);
          },
        },
        () => {
          void Promise.resolve().then(() => {
            observedInAsyncContinuation = getCorrelationId();
            resolve();
          });
        }
      );
    });

    expect(responseHeaders.get(CORRELATION_ID_HEADER)).toBe('fastify-corr-77');
    expect(observedInAsyncContinuation).toBe('fastify-corr-77');
    expect(getCorrelationId()).toBeUndefined();
  });

  it('injects correlationId via Pino mixin() into both request.log and fastify.log without duplicate keys', async () => {
    const opts = createFastifyLoggerOptions('finance-service');
    expect(opts.logger).not.toBe(false);
    if (opts.logger === false) return;

    expect(opts.logger.mixin()).toEqual({});

    let registeredHook:
      | ((
          req: { id: string },
          reply: { header: (name: string, value: string) => unknown },
          done: () => void
        ) => void)
      | undefined;

    const fakeApp: FastifyCorrelationApp = {
      addHook: (_name, hook) => {
        registeredHook = hook;
      },
    };
    registerFastifyCorrelation(fakeApp);

    const loggerConfig = opts.logger;
    const emitNdjson = (
      bindings: Record<string, unknown>,
      level: string,
      msg: string
    ): string => {
      const mixed = loggerConfig.mixin();
      const entries: Array<[string, unknown]> = [
        ...Object.entries(loggerConfig.formatters.level(level)),
        ...Object.entries(loggerConfig.base),
        ...Object.entries(bindings),
        ...Object.entries(mixed),
        ['msg', msg],
      ];
      const body = entries
        .map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`)
        .join(',');
      return `{${body}${loggerConfig.timestamp()}}`;
    };

    const emittedLines: string[] = [];
    const fastifyLog = {
      info: (msg: string) => emittedLines.push(emitNdjson({}, 'info', msg)),
    };
    const requestLog = {
      info: (msg: string) =>
        emittedLines.push(emitNdjson({ reqId: 'fastify-corr-99' }, 'info', msg)),
    };

    await new Promise<void>((resolve) => {
      registeredHook?.(
        { id: 'fastify-corr-99' },
        { header: () => undefined },
        () => {
          void Promise.resolve().then(() => {
            requestLog.info('route log');
            fastifyLog.info('payment service log');
            resolve();
          });
        }
      );
    });

    expect(emittedLines).toHaveLength(2);
    for (const rawLine of emittedLines) {
      const keyMatches = rawLine.match(/"correlationId"\s*:/g) ?? [];
      expect(keyMatches).toHaveLength(1);
      const parsed = JSON.parse(rawLine) as Record<string, unknown>;
      expect(parsed.service).toBe('finance-service');
      expect(parsed.correlationId).toBe('fastify-corr-99');
      expect(typeof parsed.ts).toBe('string');
    }
    expect(opts.logger.mixin()).toEqual({});
  });
});
