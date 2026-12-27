# Packages the output of `next build`, see build-frontend in .github/workflows/v7-stack.yml.
# Debian, because the runner that builds the native modules uses glibc too.
FROM node:26-slim
WORKDIR /app
RUN chown node:node /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV TZ=Europe/Amsterdam

COPY --chown=node:node apps/frontend/.next/standalone ./
COPY --chown=node:node apps/frontend/public ./apps/frontend/public
COPY --chown=node:node apps/frontend/.next/static ./apps/frontend/.next/static
RUN mkdir -p apps/frontend/.next/cache && chown node:node apps/frontend/.next/cache

USER node

# Exercise the native binding and bundled libvips in the final runtime image.
# Loading sharp during next build alone does not validate this stage.
RUN node -e "const sharp = require(process.argv[1]); sharp({ create: { width: 1, height: 1, channels: 4, background: '#00000000' } }).png().toBuffer().then(() => console.log('Sharp runtime smoke test passed'), error => { console.error(error); process.exit(1); });" /app/apps/frontend/.next/node_modules/sharp-*

EXPOSE 3000
ENV PORT=3000

CMD ["node", "apps/frontend/server.js"]
