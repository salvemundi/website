FROM node:26-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@12.21.0
WORKDIR /app

FROM base AS builder
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/frontend/package.json ./apps/frontend/
COPY apps/services/finance-service/package.json ./apps/services/finance-service/
COPY apps/services/azure-sync-service/package.json ./apps/services/azure-sync-service/
COPY apps/services/mail-service/package.json ./apps/services/mail-service/
COPY apps/services/azure-management-service/package.json ./apps/services/azure-management-service/
COPY apps/services/mcp-service/package.json ./apps/services/mcp-service/
COPY apps/services/mobile-notification-service/package.json ./apps/services/mobile-notification-service/
COPY apps/services/monitoring-service/package.json ./apps/services/monitoring-service/
COPY packages/validations/package.json ./packages/validations/
COPY packages/db/package.json ./packages/db/
COPY packages/logging/package.json ./packages/logging/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter=@salvemundi/azure-management-service...

COPY packages/db ./packages/db
RUN pnpm --filter=@salvemundi/db build

COPY packages/validations ./packages/validations
RUN pnpm --filter=@salvemundi/validations build

COPY packages/logging ./packages/logging
RUN pnpm --filter=@salvemundi/logging build

COPY apps/services/azure-management-service ./apps/services/azure-management-service
RUN pnpm --filter=@salvemundi/azure-management-service build

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm deploy --filter=@salvemundi/azure-management-service --prod --legacy /app/pruned

FROM node:26-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
RUN apk add --no-cache tzdata
ENV TZ=Europe/Amsterdam

COPY --from=builder --chown=node:node /app/pruned ./
COPY --from=builder --chown=node:node /app/apps/services/azure-management-service/dist ./dist

USER node

EXPOSE 3004
CMD ["node", "dist/server.js"]