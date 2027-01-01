import {
  CORRELATION_ID_HEADER,
  getCorrelationId,
  resolveCorrelationId,
  runWithCorrelationId,
  withCorrelationHeader,
} from './correlation';
import { writeNdjsonLog } from './ndjson';

interface MinimalIncomingRequest {
  headers?: Record<string, string | string[] | undefined>;
}

interface MinimalSerializedRequest {
  method?: string;
  url?: string;
  ip?: string;
  remoteAddress?: string;
}

export interface FastifyLoggerOptions {
  base: { service: string };
  messageKey: 'msg';
  timestamp: () => string;
  formatters: {
    level: (label: string) => { level: string };
  };
  mixin: () => { correlationId?: string };
  redact: {
    paths: string[];
    censor: string;
  };
  serializers: {
    req: (req: MinimalSerializedRequest) => {
      method: string | undefined;
      url: string | undefined;
      remoteAddress: string | undefined;
    };
  };
}

export interface FastifyServerLoggingOptions {
  logger: FastifyLoggerOptions | false;
  requestIdHeader: string;
  genReqId: (req: MinimalIncomingRequest) => string;
}

export interface FastifyCorrelationRequest {
  id: string;
}

export interface FastifyCorrelationReply {
  header: (name: string, value: string) => unknown;
}

export interface FastifyCorrelationApp {
  addHook: (
    name: 'onRequest',
    hook: (
      request: FastifyCorrelationRequest,
      reply: FastifyCorrelationReply,
      done: () => void
    ) => void
  ) => unknown;
}

export function createFastifyLoggerOptions(
  serviceName: string,
  options?: { enabled?: boolean }
): FastifyServerLoggingOptions {
  const enabled = options?.enabled ?? true;
  return {
    logger: enabled
      ? {
          base: { service: serviceName },
          messageKey: 'msg',
          timestamp: () => `,"ts":"${new Date().toISOString()}"`,
          formatters: {
            level: (label: string) => ({ level: label }),
          },
          mixin: () => {
            const correlationId = getCorrelationId();
            return correlationId ? { correlationId } : {};
          },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-webhook-secret"]',
              '*.password',
              '*.token',
              '*.secret',
              '*.authorization',
            ],
            censor: '[REDACTED]',
          },
          serializers: {
            req: (req: MinimalSerializedRequest) => ({
              method: req.method,
              url: typeof req.url === 'string' ? req.url.split('?')[0] : undefined,
              remoteAddress: req.ip ?? req.remoteAddress,
            }),
          },
        }
      : false,
    requestIdHeader: CORRELATION_ID_HEADER,
    genReqId: (req: MinimalIncomingRequest) =>
      resolveCorrelationId(req.headers?.['x-correlation-id']),
  };
}

export function registerFastifyCorrelation(app: FastifyCorrelationApp): void {
  app.addHook('onRequest', (request, reply, done) => {
    const correlationId = resolveCorrelationId(request.id);
    reply.header(CORRELATION_ID_HEADER, correlationId);
    runWithCorrelationId(correlationId, () => {
      done();
    });
  });
}

export {
  CORRELATION_ID_HEADER,
  resolveCorrelationId,
  runWithCorrelationId,
  withCorrelationHeader,
  writeNdjsonLog,
};
