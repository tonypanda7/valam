# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS api-build
WORKDIR /app
COPY apps/api/package*.json ./
RUN npm ci --no-audit --no-fund
COPY apps/api/tsconfig.json ./
COPY apps/api/src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS api
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3200
COPY --from=api-build /app/node_modules ./node_modules
COPY --from=api-build /app/dist ./dist
COPY apps/api/migrations ./migrations
USER node
CMD ["node", "dist/main.js"]

FROM node:24-bookworm-slim AS web-build
WORKDIR /app/apps/mobile
COPY apps/mobile/package*.json ./
RUN npm ci --no-audit --no-fund
COPY apps/mobile ./
# Shared modules are dependency-free and contain no server configuration.
COPY apps/api/src/shared ../api/src/shared
COPY apps/api/src/sms/banks.ts apps/api/src/sms/filter.ts apps/api/src/sms/fields.ts apps/api/src/sms/upload.ts ../api/src/sms/
ENV NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_API_URL=/api CI=1
RUN npx expo export --platform web --max-workers 2

FROM caddy:2.11-alpine AS web
COPY deploy/Caddyfile deploy/Caddyfile.tunnel deploy/routes.caddy /etc/caddy/
COPY --from=web-build /app/apps/mobile/dist /srv
