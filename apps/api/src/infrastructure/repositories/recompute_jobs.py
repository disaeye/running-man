from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import cast
from uuid import UUID, uuid4

from psycopg import AsyncConnection, Connection
from psycopg.rows import DictRow

from infrastructure.db.pool import get_pool, open_pool

LEASE_SECONDS = 120

# The request for a recompute, as one statement. A change to the raw data
# writes this row in the same transaction as the change itself, so the request
# cannot be lost when the process dies between the change and the ask.
_ENQUEUE_SQL = """
INSERT INTO activity_recompute_jobs (
    athlete_id, status, trigger, generation, requested_at, available_at, attempts
) VALUES (%s, 'pending', %s, 1, now(), now(), 0)
ON CONFLICT (athlete_id) DO UPDATE SET
    status = CASE WHEN activity_recompute_jobs.status = 'running'
        THEN 'running' ELSE 'pending' END,
    trigger = EXCLUDED.trigger,
    generation = activity_recompute_jobs.generation + 1,
    requested_at = now(),
    available_at = now(),
    attempts = CASE WHEN activity_recompute_jobs.status = 'running'
        THEN activity_recompute_jobs.attempts ELSE 0 END,
    claimed_at = CASE WHEN activity_recompute_jobs.status = 'running'
        THEN activity_recompute_jobs.claimed_at ELSE NULL END,
    claimed_generation = CASE WHEN activity_recompute_jobs.status = 'running'
        THEN activity_recompute_jobs.claimed_generation ELSE NULL END,
    finished_at = NULL,
    last_error = NULL
RETURNING generation
"""


@dataclass(frozen=True, slots=True)
class RecomputeJob:
    athlete_id: UUID
    trigger: str
    generation: int
    claimed_generation: int
    attempts: int
    claimed_token: UUID
    # ``max(dirty_id)`` for this athlete when the job was claimed. Only dirty
    # ranges at or below this mark were visible to the run, so only those are
    # cleared on completion; anything written after the claim belongs to the
    # next run (which the generation fence re-queues).
    dirty_watermark: int = 0
    # The earliest local day any visible dirty range starts at, or ``None``
    # when an unbounded range is pending (or the ledger is empty). A bounded
    # start lets a computation reuse its already-published prefix.
    dirty_from: date | None = None


_WATERMARK_SQL = (
    "SELECT COALESCE(max(dirty_id), 0) AS mark FROM derived_dirty_ranges WHERE athlete_id = %s"
)

# Only a freshly appended activity-load invalidation can certify this bound.
# Missing or open activity-load ranges fall back to the full calculation.
_DIRTY_FROM_SQL = """
SELECT CASE WHEN count(*) FILTER (WHERE scope = 'activity_load') = 0
                 OR bool_or(day_from IS NULL) THEN NULL
           ELSE min(day_from) END AS day
FROM derived_dirty_ranges WHERE athlete_id = %s AND dirty_id <= %s
"""

# Cleared only when the claimed generation is still current: a newer write has
# bumped the generation and its dirty ranges must survive for the next run.
_CLEAR_SQL = """
DELETE FROM derived_dirty_ranges
WHERE athlete_id = %s AND dirty_id <= %s
"""


def _generation(row: DictRow | None) -> int:
    if row is None:
        raise RuntimeError("recompute job enqueue returned no generation")
    return int(row["generation"])


def enqueue_recompute_sync(conn: Connection, athlete_id: UUID, trigger: str) -> int:
    """Use the same queue SQL from a synchronous writer's transaction."""
    with conn.cursor() as cur:
        cur.execute(_ENQUEUE_SQL, (athlete_id, trigger[:200]))
        row = cur.fetchone()
    if row is None:
        raise RuntimeError("recompute job enqueue returned no generation")
    return int(row[0])


class RecomputeJobRepo:
    async def enqueue(
        self,
        athlete_id: UUID,
        trigger: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> int:
        """Ask for a recompute, and return the generation that request carries.

        With ``conn`` the request is written on the caller's connection and
        takes part in its transaction: the request exists exactly when the
        change it belongs to exists. Without it, the request is written and
        committed on its own.
        """
        if conn is not None:
            async with conn.cursor() as cur:
                _ = await cur.execute(_ENQUEUE_SQL, (athlete_id, trigger[:200]))
                row = await cur.fetchone()
            return _generation(row)
        await open_pool()
        async with get_pool().connection() as own_conn, own_conn.cursor() as cur:
            _ = await cur.execute(_ENQUEUE_SQL, (athlete_id, trigger[:200]))
            row = await cur.fetchone()
            await own_conn.commit()
        return _generation(row)

    async def claim_next(self, athlete_id: UUID | None = None) -> RecomputeJob | None:
        await open_pool()
        query = """
        WITH candidate AS (
            SELECT athlete_id
            FROM activity_recompute_jobs
            WHERE (
                (status IN ('pending', 'failed') AND available_at <= now())
                OR (status = 'running' AND claimed_at < now() - make_interval(secs => %s))
            )
              AND (%s::uuid IS NULL OR athlete_id = %s)
            ORDER BY requested_at, athlete_id
            FOR UPDATE SKIP LOCKED
            LIMIT 1
        )
        UPDATE activity_recompute_jobs AS jobs
        SET status = 'running', attempts = jobs.attempts + 1,
            claimed_at = now(), claimed_generation = jobs.generation,
            claimed_token = %s, last_error = NULL
        FROM candidate
        WHERE jobs.athlete_id = candidate.athlete_id
        RETURNING jobs.athlete_id, jobs.trigger, jobs.generation,
                  jobs.claimed_generation, jobs.attempts, jobs.claimed_token
        """
        claimed_token = uuid4()
        async with get_pool().connection() as conn, conn.cursor() as cur:
            _ = await cur.execute(query, (LEASE_SECONDS, athlete_id, athlete_id, claimed_token))
            row = await cur.fetchone()
            if row is None:
                await conn.commit()
                return None
            # Read the mark inside the claim transaction so it can only include
            # ranges that committed before this claim.
            _ = await cur.execute(_WATERMARK_SQL, (row["athlete_id"],))
            watermark = await cur.fetchone()
            mark = int(watermark["mark"]) if watermark else 0
            _ = await cur.execute(_DIRTY_FROM_SQL, (row["athlete_id"], mark))
            dirty = await cur.fetchone()
            await conn.commit()
        return RecomputeJob(
            athlete_id=cast(UUID, row["athlete_id"]),
            trigger=str(row["trigger"]),
            generation=int(row["generation"]),
            claimed_generation=int(row["claimed_generation"]),
            attempts=int(row["attempts"]),
            claimed_token=cast(UUID, row["claimed_token"]),
            dirty_watermark=int(watermark["mark"]) if watermark else 0,
            dirty_from=dirty["day"] if dirty else None,
        )

    async def heartbeat(self, job: RecomputeJob) -> None:
        await open_pool()
        async with get_pool().connection() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "UPDATE activity_recompute_jobs SET claimed_at = now() "
                "WHERE athlete_id = %s AND status = 'running' AND claimed_token = %s",
                (job.athlete_id, job.claimed_token),
            )
            await conn.commit()

    async def complete(self, job: RecomputeJob) -> None:
        await open_pool()
        async with get_pool().connection() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                """
                UPDATE activity_recompute_jobs SET
                    status = CASE WHEN generation = %s THEN 'succeeded' ELSE 'pending' END,
                    available_at = CASE WHEN generation = %s THEN available_at ELSE now() END,
                    finished_at = CASE WHEN generation = %s THEN now() END,
                    attempts = 0, claimed_at = NULL, claimed_generation = NULL,
                    claimed_token = NULL, last_error = NULL
                WHERE athlete_id = %s AND status = 'running' AND claimed_token = %s
                RETURNING status
                """,
                (
                    job.claimed_generation,
                    job.claimed_generation,
                    job.claimed_generation,
                    job.athlete_id,
                    job.claimed_token,
                ),
            )
            row = await cur.fetchone()
            if row is not None and row["status"] == "succeeded":
                # The guarded update owns the queue row until commit. Writers
                # lock it before touching the ledger, including deduped ranges.
                _ = await cur.execute(_CLEAR_SQL, (job.athlete_id, job.dirty_watermark))
            await conn.commit()

    async def fail(self, job: RecomputeJob, error: Exception) -> None:
        await open_pool()
        message = f"{type(error).__name__}: {error}"[:2000]
        query = """
        UPDATE activity_recompute_jobs SET
            status = CASE WHEN generation = %s THEN 'failed' ELSE 'pending' END,
            available_at = CASE WHEN generation = %s
                THEN now() + LEAST(900, 5 * power(2, LEAST(attempts - 1, 8))) * interval '1 second'
                ELSE now() END,
            attempts = CASE WHEN generation = %s THEN attempts ELSE 0 END,
            claimed_at = NULL,
            claimed_generation = NULL,
            claimed_token = NULL,
            finished_at = CASE WHEN generation = %s THEN now() ELSE NULL END,
            last_error = %s
        WHERE athlete_id = %s AND status = 'running' AND claimed_token = %s
        """
        async with get_pool().connection() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                query,
                (
                    job.claimed_generation,
                    job.claimed_generation,
                    job.claimed_generation,
                    job.claimed_generation,
                    message,
                    job.athlete_id,
                    job.claimed_token,
                ),
            )
            await conn.commit()

    async def get_status(self, athlete_id: UUID) -> DictRow | None:
        await open_pool()
        async with get_pool().connection() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT status, trigger, requested_at, finished_at, attempts, generation, "
                "last_error FROM activity_recompute_jobs WHERE athlete_id = %s",
                (athlete_id,),
            )
            return await cur.fetchone()
