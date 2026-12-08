# syntax=docker/dockerfile:1
# The web image: Next.js 16 in production mode (`next start`).
# Build context is apps/web. API_URL is passed at build time because Next.js
# compiles rewrites() into routes-manifest.json during `next build`.
#   runtime  production server
#   dev      `next dev` with the source bind-mounted (compose.dev.yaml)

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
ARG API_URL=http://api:31001
ENV NEXT_TELEMETRY_DISABLED=1 \
    API_URL=${API_URL}
COPY . .
RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=UTC \
    PORT=31000
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/next.config.js ./next.config.js
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next ./.next
USER node
EXPOSE 31000
CMD ["sh", "-c", "exec node node_modules/next/dist/bin/next start -p \"$PORT\""]

FROM deps AS dev
ENV NODE_ENV=development \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=UTC \
    PORT=31000
COPY . .
USER node
CMD ["sh", "-c", "exec node node_modules/next/dist/bin/next dev -p \"$PORT\""]
