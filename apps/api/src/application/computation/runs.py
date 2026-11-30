from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final, Literal, cast
from uuid import UUID

import psycopg
from psycopg.rows import DictRow

RunStatus = Literal["running", "success", "failed", "skipped"]

_LOCK_SEED: Final = 0


@dataclass(frozen=True, slots=True)
class ComputationRunSpec:
    athlete_id: UUID
    computation_kind: str
    algorithm_version: str
    input_fingerprint: str
    trigger: str
    input_window_start: datetime | None = None
    input_window_end: datetime | None = None
    input_timezone: str = "UTC"


@dataclass(frozen=True, slots=True)
class ComputationRunResult:
    computation_run_id: UUID
    status: RunStatus
    rows_affected: int


class ComputationRunRepository:
    async def acquire_kind_lock(
        self, conn: psycopg.AsyncConnection[DictRow], athlete_id: UUID, kind: str
    ) -> None:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT pg_advisory_lock(hashtextextended(%s, %s))",
                (f"{athlete_id}|{kind}", _LOCK_SEED),
            )

    async def release_kind_lock(
        self, conn: psycopg.AsyncConnection[DictRow], athlete_id: UUID, kind: str
    ) -> None:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT pg_advisory_unlock(hashtextextended(%s, %s))",
                (f"{athlete_id}|{kind}", _LOCK_SEED),
            )

    async def reusable_publication(
        self, conn: psycopg.AsyncConnection[DictRow], spec: ComputationRunSpec
    ) -> UUID | None:
        """Only reuse the active publication with exactly the expected number of facts."""
        cur = await conn.execute(
            """
            SELECT r.id FROM published_metric_results p
            JOIN computation_runs r ON r.id = p.computation_run_id
            WHERE p.athlete_id = %s AND p.computation_kind = %s
              AND r.algorithm_version = %s AND r.input_fingerprint = %s
              AND r.input_timezone = %s AND r.status = 'success'
              AND r.rows_affected = (
                  SELECT count(*) FROM derived_metric_facts f
                  WHERE f.computation_run_id = r.id AND f.athlete_id = r.athlete_id
              )
            """,
            (spec.athlete_id, spec.computation_kind, spec.algorithm_version,
             spec.input_fingerprint, spec.input_timezone),
        )
        row = await cur.fetchone()
        return cast(UUID, row["id"]) if row is not None else None

    async def insert_run(
        self,
        conn: psycopg.AsyncConnection[DictRow],
        spec: ComputationRunSpec,
        status: RunStatus,
        rows_affected: int = 0,
        detail: Mapping[str, object] | None = None,
    ) -> UUID:
        query = """
        INSERT INTO computation_runs (
            athlete_id, computation_kind, algorithm_version, input_fingerprint,
            trigger, input_window_start, input_window_end, status, rows_affected,
            finished_at, detail, input_timezone
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s)
        RETURNING id
        """
        finished_at = datetime.now(UTC) if status != "running" else None
        payload = json.dumps(dict(detail or {}), ensure_ascii=True, sort_keys=True)
        async with conn.cursor() as cur:
            _ = await cur.execute(
                query,
                (
                    spec.athlete_id,
                    spec.computation_kind,
                    spec.algorithm_version,
                    spec.input_fingerprint,
                    spec.trigger,
                    spec.input_window_start,
                    spec.input_window_end,
                    status,
                    rows_affected,
                    finished_at,
                    payload,
                    spec.input_timezone,
                ),
            )
            row = await cur.fetchone()
        assert row is not None
        return cast(UUID, row["id"])

    async def finish_run(
        self,
        conn: psycopg.AsyncConnection[DictRow],
        run_id: UUID,
        status: Literal["success", "failed"],
        rows_affected: int,
        detail: Mapping[str, object] | None = None,
    ) -> None:
        query = """
        UPDATE computation_runs
        SET status = %s, rows_affected = %s, finished_at = now(),
            updated_at = now(), detail = detail || %s::jsonb
        WHERE id = %s
        """
        payload = json.dumps(dict(detail or {}), ensure_ascii=True, sort_keys=True)
        async with conn.cursor() as cur:
            _ = await cur.execute(query, (status, rows_affected, payload, run_id))


RUN_REPOSITORY = ComputationRunRepository()
