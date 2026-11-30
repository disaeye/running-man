from __future__ import annotations

from uuid import UUID

import psycopg


def ensure_failure_schema(db_conn: psycopg.Connection, athlete_id: UUID) -> None:
    with db_conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash') "
            "ON CONFLICT DO NOTHING",
            (athlete_id, "canonical-ingestion@example.com"),
        )
        for table in _DROP_TABLES:
            cur.execute(f"DROP TABLE IF EXISTS {table} CASCADE")
        for statement in _CREATE_TABLES:
            cur.execute(statement)
        cur.execute(
            "INSERT INTO user_integrations (athlete_id, source, settings) "
            "VALUES (%s, 'fit', '{\"primary_activity_source\": \"true\"}'::jsonb)",
            (athlete_id,),
        )


_DROP_TABLES = (
    "integration_sync_errors",
    "source_records",
    "integration_sync_runs",
    "user_integrations",
)

_CREATE_TABLES = (
    """
    CREATE TABLE user_integrations (
        athlete_id UUID NOT NULL,
        source TEXT NOT NULL,
        connected BOOLEAN NOT NULL DEFAULT TRUE,
        settings JSONB NOT NULL DEFAULT '{}'::jsonb
    )
    """,
    """
    CREATE TABLE integration_sync_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        athlete_id UUID NOT NULL,
        source TEXT NOT NULL,
        trigger TEXT NOT NULL DEFAULT 'manual',
        window_start DATE,
        window_end DATE,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at TIMESTAMPTZ,
        status TEXT NOT NULL DEFAULT 'running',
        job_id UUID,
        activities_seen INTEGER DEFAULT 0,
        activities_upserted INTEGER DEFAULT 0,
        activities_deduplicated INTEGER DEFAULT 0,
        errors_count INTEGER DEFAULT 0
    )
    """,
    """
    CREATE TABLE source_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        athlete_id UUID NOT NULL,
        source TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        raw_payload JSONB NOT NULL,
        payload_hash TEXT NOT NULL,
        sync_run_id UUID,
        status TEXT NOT NULL
    )
    """,
    """
    CREATE UNIQUE INDEX uq_source_records_dedup
        ON source_records (athlete_id, source, entity_type, source_record_id)
    """,
    """
    CREATE TABLE integration_sync_errors (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        sync_run_id UUID NOT NULL,
        athlete_id UUID NOT NULL,
        source TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        source_record_id TEXT,
        activity_id TEXT,
        error_code TEXT,
        message TEXT NOT NULL,
        retryable BOOLEAN DEFAULT TRUE
    )
    """,
)
