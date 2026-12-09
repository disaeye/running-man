# syntax=docker/dockerfile:1
# The web image: Next.js 16 in production mode (`next start`).
# Build context is apps/web. API_URL is passed at build time because Next.js
# compiles rewrites() into routes-manifest.json during `next build`.
#   runtime  production server. It extends `deps` so node_modules is never
#            copied between stages (that 1.5 GB chown copy cost ~90 s per build
#            and doubled the exported layer); only the small build outputs move.
#   dev      `next dev` with the source bind-mounted (compose.dev.yaml)
# Cache mounts keep the npm download cache and Next's build cache out of the
# image while letting repeat builds reuse them.

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
ARG API_URL=http://api:31001
ENV NEXT_TELEMETRY_DISABLED=1 \
    API_URL=${API_URL}
COPY . .
# Next keeps its webpack cache in .next/cache: a cache mount makes incremental
# builds faster and keeps the cache out of the image.
RUN --mount=type=cache,target=/app/.next/cache npm run build

FROM deps AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=UTC \
    PORT=31000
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
