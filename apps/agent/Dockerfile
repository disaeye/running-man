# syntax=docker/dockerfile:1
# The agent service image: Node 24 + TypeScript (pg + pi-agent-core + MCP client).
# Build context is repo root (filtered by apps/agent/Dockerfile.dockerignore) so
# contracts/agent/v1/guardrails.yaml can be packaged cleanly.
#   runtime  compiled TypeScript server (dist/src/entries/api-server.js)

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY apps/agent/package.json apps/agent/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY apps/agent/tsconfig.json apps/agent/tsconfig.build.json ./
COPY apps/agent/src ./src
COPY apps/agent/scripts ./scripts
RUN npm run build

FROM deps AS runtime
ENV NODE_ENV=production \
    TZ=UTC \
    HOST=0.0.0.0 \
    PORT=31005 \
    AGENT_GUARDRAILS_PATH=/app/contracts/agent/v1/guardrails.yaml \
    AGENT_SKILLS_DIR=/app/skills \
    AGENT_MIGRATIONS_DIR=/app/migrations
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node apps/agent/migrations ./migrations
COPY --chown=node:node apps/agent/skills ./skills
COPY --chown=node:node contracts/agent/v1/guardrails.yaml ./contracts/agent/v1/guardrails.yaml
USER node
EXPOSE 31005
CMD ["sh", "-c", "exec node dist/src/entries/api-server.js"]
