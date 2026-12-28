FROM oven/bun:1.5.0-alpine
WORKDIR /app
COPY apps/services/mobile-notification-service/package.json ./package.json
# No lifecycle scripts or development dependencies are needed by this worker.
RUN bun install --production --ignore-scripts --no-save && rm -rf /root/.bun
COPY apps/services/mobile-notification-service/src ./src
COPY packages/validations/src/permissions.ts ./permissions-config.ts
USER bun
CMD ["bun", "src/server.mjs"]
