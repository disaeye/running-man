# syntax=docker/dockerfile:1
# The web image: Next.js 16 in production mode (`next start`).
# Build context is the repo root so `contracts/v1/openapi.json` is available
# for `npm run api:generate` (triggered via `prebuild`).

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /repo/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
ARG API_URL=http://api:31001
ENV NEXT_TELEMETRY_DISABLED=1 \
    API_URL=${API_URL}
COPY contracts/v1/openapi.json /repo/contracts/v1/openapi.json
COPY apps/web/ ./
RUN --mount=type=cache,target=/repo/apps/web/.next/cache npm run build

FROM deps AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=UTC \
    PORT=31000
COPY --from=build --chown=node:node /repo/apps/web/next.config.js ./next.config.js
COPY --from=build --chown=node:node /repo/apps/web/public ./public
COPY --from=build --chown=node:node /repo/apps/web/.next ./.next
USER node
EXPOSE 31000
CMD ["sh", "-c", "exec node node_modules/next/dist/bin/next start -p \"$PORT\""]
