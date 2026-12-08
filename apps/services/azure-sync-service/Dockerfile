FROM oven/bun:1.4.5-alpine AS base
ENV BUN_INSTALL_CACHE_DIR="/bun-cache"
WORKDIR /app

FROM base AS builder
COPY bun.lock bunfig.toml package.json ./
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

RUN --mount=type=cache,id=bun,target=/bun-cache bun install --production --frozen-lockfile --filter=@salvemundi/azure-sync-service...

COPY packages/db ./packages/db
COPY packages/validations ./packages/validations
COPY packages/logging ./packages/logging
COPY apps/services/azure-sync-service ./apps/services/azure-sync-service
RUN bun run --filter=@salvemundi/azure-sync-service build
# Migrations run from this image in the v7-stack deploy
RUN bun build packages/db/src/migrate.ts --target=bun --outfile packages/db/dist/migrate.js

FROM oven/bun:1.4.5-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
RUN apk add --no-cache tzdata
ENV TZ=Europe/Amsterdam

COPY --from=builder --chown=bun:bun /app/apps/services/azure-sync-service/dist ./dist
COPY --from=builder --chown=bun:bun /app/packages/db/dist/migrate.js ./db/dist/migrate.js
COPY --from=builder --chown=bun:bun /app/packages/db/drizzle ./db/drizzle

USER bun

EXPOSE 3002
CMD ["bun", "dist/server.js"]