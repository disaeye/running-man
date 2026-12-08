#!/bin/bash
# Runs once on the first start of an empty PostgreSQL data directory as POSTGRES_USER.
# Creates the application role and both application and test databases.
set -euo pipefail

: "${WIND_RUNNER_PASSWORD:?WIND_RUNNER_PASSWORD must be set in .env}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  --set=app_password="$WIND_RUNNER_PASSWORD" <<'SQL'
CREATE ROLE wind_runner LOGIN PASSWORD :'app_password';
CREATE DATABASE wind_runner OWNER wind_runner;
CREATE DATABASE wind_runner_test OWNER wind_runner;
SQL
