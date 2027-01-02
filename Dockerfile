FROM node:20-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY client/package*.json ./client/
COPY admin/package*.json ./admin/
COPY auth/package*.json ./auth/
RUN for app in client admin auth; do (cd "$app" && npm ci --include=dev --no-audit --no-fund --legacy-peer-deps) || exit 1; done
COPY client ./client
COPY admin ./admin
COPY auth ./auth
COPY scripts/build-production.mjs ./scripts/
RUN node scripts/build-production.mjs

FROM node:20-alpine AS revision
WORKDIR /src
COPY server/utils/ossVersion.js ./server/utils/
COPY package.json .gi[t] ./.git/
RUN node -e "require('fs').writeFileSync('/build-commit', require('./server/utils/ossVersion').getRunningCommit('/src'))"

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV SPOTIQUEUE_DOCKER=1
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY shared ./shared
COPY server ./server
COPY scripts/run-migrations.mjs ./scripts/
COPY --from=revision /build-commit ./.build-commit
COPY --from=build /app/client/build ./client/build
COPY --from=build /app/admin/build ./admin/build
COPY --from=build /app/auth/build ./auth/build
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1
CMD ["node", "server/index.oss.js"]
