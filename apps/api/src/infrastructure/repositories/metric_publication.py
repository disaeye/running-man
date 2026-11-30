"""Validate and switch the visible metric generation in the writer transaction."""

from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow


async def computation_timezone(conn: AsyncConnection[DictRow], athlete_id: UUID) -> str:
    cur = await conn.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
    row = await cur.fetchone()
    return str(row["timezone"] or "UTC") if row is not None else "UTC"


async def publish_metric_results(conn: AsyncConnection[DictRow], run_id: UUID) -> None:
    cur = await conn.execute(
        """
        INSERT INTO published_metric_results (athlete_id, computation_kind, computation_run_id)
        SELECT r.athlete_id, r.computation_kind, r.id
        FROM computation_runs r
        WHERE r.id = %s AND r.status = 'success' AND r.input_timezone IS NOT NULL
          AND (SELECT count(*) FROM derived_metric_facts f
               WHERE f.computation_run_id = r.id) = r.rows_affected
          AND NOT EXISTS (
              SELECT 1 FROM derived_metric_facts f WHERE f.computation_run_id = r.id
                AND (f.athlete_id <> r.athlete_id OR f.algorithm_version <> r.algorithm_version
                     OR f.value IN ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8))
          )
        ON CONFLICT (athlete_id, computation_kind) DO UPDATE
        SET computation_run_id = EXCLUDED.computation_run_id
        """,
        (run_id,),
    )
    if cur.rowcount != 1:
        raise ValueError("computed metric result set failed publication validation")
