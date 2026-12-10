#!/bin/bash
# Runs once on the first start of an empty PostgreSQL data directory as POSTGRES_USER.
# Creates the isolated least-privilege role and database for the Agent service.
set -euo pipefail

agent_password="${AGENT_DB_PASSWORD:-${WIND_RUNNER_PASSWORD:?AGENT_DB_PASSWORD or WIND_RUNNER_PASSWORD must be set}}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=agent_password="$agent_password" <<'SQL'
CREATE ROLE agent_app LOGIN PASSWORD :'agent_password';
CREATE DATABASE running_man_agent OWNER agent_app;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname running_man_agent <<'SQL'
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
SQL
