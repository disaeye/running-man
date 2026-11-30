"""Reading which activities are excluded from the numbers.

An activity the athlete does not want counted — a commute, a warm-up, a walk,
a strength session — still happened, so it must remain visible in lists. What
it must not do is contribute to training load, PMC, personal records, goal
progress, physiology estimation or the heart-rate histograms.

Both are achieved by setting ``ignored_at``: every derived query reads
``activity_compute``, which filters that column out (see migration
``c9d0e1f2a3b4``).

The operations that set the flags live in
:mod:`application.activities.changes`: they write the raw row and record what
that invalidates in one transaction, so the numbers can never silently fall
out of line with the athlete's record.
"""

from __future__ import annotations

from uuid import UUID

from infrastructure.db.pool import get_pool


async def list_ignored(athlete_id: UUID) -> list[dict[str, object]]:
    """Activities currently excluded from the numbers."""
    query = """
    SELECT activity_id, start_time, sport, distance_m, duration_s, ignored_at
    FROM activity_summary
    WHERE athlete_id = %s AND ignored_at IS NOT NULL
    ORDER BY start_time DESC
    """
    async with get_pool().connection() as conn, conn.cursor() as cur:
        _ = await cur.execute(query, (athlete_id,))
        return [dict(row) for row in await cur.fetchall()]


async def list_trashed(athlete_id: UUID) -> list[dict[str, object]]:
    """Soft-deleted activities, newest first."""
    query = """
    SELECT activity_id, start_time, sport, distance_m, duration_s, deleted_at
    FROM activity_summary
    WHERE athlete_id = %s AND deleted_at IS NOT NULL
    ORDER BY start_time DESC
    """
    async with get_pool().connection() as conn, conn.cursor() as cur:
        _ = await cur.execute(query, (athlete_id,))
        return [dict(row) for row in await cur.fetchall()]
