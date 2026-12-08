# syntax=docker/dockerfile:1
# The API image: FastAPI + psycopg + alembic, dependencies locked by uv.
# Build context is repo root (filtered by apps/api/Dockerfile.dockerignore) so
# contracts/v1/grading.yaml can be packaged without copying unrelated files.
#   runtime  production server (no tests, no dev tools)
#   test     runtime dependencies plus dev/test tools for in-container pytest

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

FROM base AS deps
COPY --from=uv_bin /uv /usr/local/bin/uv
COPY apps/api/pyproject.toml apps/api/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM deps AS runtime
COPY apps/api/alembic.ini apps/api/main.py ./
COPY apps/api/alembic ./alembic
COPY apps/api/src ./src
COPY apps/api/scripts ./scripts
COPY contracts/v1/grading.yaml ./contracts/v1/grading.yaml
RUN uv sync --frozen --no-dev \
    && useradd --create-home --uid 10001 --shell /usr/sbin/nologin appuser \
    && mkdir -p /var/lib/running-man/exercise-media \
    && chown -R appuser:appuser /app /var/lib/running-man
ENV PORT=31001 \
    FORWARDED_ALLOW_IPS=127.0.0.1
USER appuser
EXPOSE 31001
CMD ["sh", "-c", "exec python -m uvicorn main:app --host 0.0.0.0 --port \"$PORT\" --proxy-headers --forwarded-allow-ips \"$FORWARDED_ALLOW_IPS\""]

FROM deps AS test
COPY apps/api ./
COPY contracts/v1/grading.yaml ./contracts/v1/grading.yaml
RUN uv sync --frozen --extra dev
CMD ["sh", "-c", "alembic upgrade head && pytest -q"]
