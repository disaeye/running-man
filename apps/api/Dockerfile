# syntax=docker/dockerfile:1
# The API image: FastAPI + psycopg + alembic, dependencies locked by uv.
# Build context is repo root (filtered by apps/api/Dockerfile.dockerignore) so
# contracts/v1/grading.yaml can be packaged without copying unrelated files.
#   runtime  production server (no tests, no dev tools)
#   test     runtime dependencies plus dev/test tools for in-container pytest
# The unprivileged user is created up front and `uv sync` runs as that user, so
# the virtualenv is owned correctly without a final `chown -R /app` that copied
# every file into the runtime layer.

ARG PYTHON_VERSION=3.12
ARG UV_VERSION=0.12.24

FROM ghcr.io/astral-sh/uv:${UV_VERSION} AS uv_bin

FROM python:${PYTHON_VERSION}-slim-bookworm AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    TZ=UTC \
    VIRTUAL_ENV=/app/.venv \
    PATH=/app/.venv/bin:$PATH
WORKDIR /app
RUN useradd --create-home --uid 10001 --shell /usr/sbin/nologin appuser \
    && mkdir -p /var/lib/running-man/exercise-media \
    && chown -R appuser:appuser /app /var/lib/running-man
USER appuser

FROM base AS deps
COPY --from=uv_bin /uv /usr/local/bin/uv
COPY apps/api/pyproject.toml apps/api/uv.lock ./
RUN --mount=type=cache,target=/home/appuser/.cache/uv,uid=10001,gid=10001 uv sync --frozen --no-dev --no-install-project

FROM deps AS runtime
# Owned by appuser: the editable install writes *.egg-info into src/.
COPY --chown=appuser:appuser apps/api/alembic.ini apps/api/main.py apps/api/mcp_main.py ./
COPY --chown=appuser:appuser apps/api/alembic ./alembic
COPY --chown=appuser:appuser apps/api/src ./src
COPY --chown=appuser:appuser apps/api/scripts ./scripts
COPY --chown=appuser:appuser contracts/v1/grading.yaml ./contracts/v1/grading.yaml
RUN --mount=type=cache,target=/home/appuser/.cache/uv,uid=10001,gid=10001 uv sync --frozen --no-dev
ENV PORT=31001 \
    FORWARDED_ALLOW_IPS=127.0.0.1
EXPOSE 31001
CMD ["sh", "-c", "exec python -m uvicorn main:app --host 0.0.0.0 --port \"$PORT\" --proxy-headers --forwarded-allow-ips \"$FORWARDED_ALLOW_IPS\""]

FROM deps AS test
COPY --chown=appuser:appuser apps/api ./
COPY --chown=appuser:appuser contracts/v1/grading.yaml ./contracts/v1/grading.yaml
RUN --mount=type=cache,target=/home/appuser/.cache/uv,uid=10001,gid=10001 uv sync --frozen --extra dev
# The test container bind-mounts the checkout and Docker creates the venv
# mountpoint as root, so pytest keeps running as root.
# hadolint ignore=DL3002
USER root
CMD ["sh", "-c", "alembic upgrade head && pytest -q"]
