"""Atomic termination of one goal and the plan it owns.

Terminating a goal is one business operation with four effects that must not
drift apart:

1. the goal stops being effective (``terminated_at``);
2. its not-yet-executed current and future sessions leave the plan
   (``status='cancelled'``, ``deleted_by='goal_terminated'``);
3. its pending load-adjustment proposals are closed;
4. everything that already happened stays: completed sessions, missed past
   sessions, real activities, plan revision snapshots.

All four run in one transaction on one connection, so a failure anywhere leaves
the goal and its plan exactly as they were.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from psycopg import AsyncCursor
from psycopg.rows import DictRow

from infrastructure.db.plan_lock import bump_plan_version, lock_athlete_plan
from infrastructure.db.pool import get_pool, open_pool

# abandon: the goal stops being effective but stays visible in the goal list.
# remove:  the same, and the goal also leaves the list while its history stays.
TerminationMode = Literal["abandon", "remove"]


@dataclass(frozen=True, slots=True)
class GoalTerminationResult:
    """What one termination changed."""

    found: bool
    status: str
    withdrawn_sessions: int
    cancelled_adjustments: int


_LOCK_GOAL_SQL = """
SELECT goal_id, status::text AS status, deleted_at
FROM goals
WHERE athlete_id = %s AND goal_id = %s
FOR UPDATE
"""

# The athlete's own day decides what "current and future" means: a session
# scheduled earlier today is still executable, so it must leave the plan with
# the goal. Sessions on earlier days are history and stay untouched.
_WITHDRAW_SESSIONS_SQL = """
WITH withdrawn AS (
    UPDATE training_calendar
    SET status = 'cancelled',
        deleted_by = 'goal_terminated'
    WHERE athlete_id = %s
      AND plan_goal_id = %s
      AND status = 'planned'
      AND done = false
      AND (
        start_time AT TIME ZONE (SELECT timezone FROM athletes WHERE id = %s)
      )::date >= (
        now() AT TIME ZONE (SELECT timezone FROM athletes WHERE id = %s)
      )::date
    RETURNING event_id
)
SELECT count(*)::int AS withdrawn FROM withdrawn
"""

_CANCEL_ADJUSTMENTS_SQL = """
UPDATE plan_adjustments
SET status = 'cancelled',
    decided_at = now()
WHERE athlete_id = %s
  AND status = 'pending'
  AND event_id IN (
    SELECT event_id FROM training_calendar
    WHERE athlete_id = %s AND plan_goal_id = %s
  )
"""

_MARK_TERMINATED_SQL = """
UPDATE goals
SET status = 'abandoned',
    terminated_at = now(),
    deleted_at = CASE WHEN %s THEN now() ELSE deleted_at END,
    is_primary = false,
    updated_at = now()
WHERE athlete_id = %s AND goal_id = %s
RETURNING goal_id
"""

# 重新启用一个被放弃的目标：它重新有效，但它生成且尚未执行的课已经随终止
# 一起撤下，所以恢复时必须重新生成计划，而不是把旧课原样放回来。
_RESTORE_GOAL_SQL = """
UPDATE goals
SET status = 'active',
    terminated_at = NULL,
    is_primary = false,
    updated_at = now()
WHERE athlete_id = %s AND goal_id = %s AND deleted_at IS NULL
RETURNING goal_id
"""


class GoalTerminationRepo:
    """One transaction that terminates a goal and the plan it owns."""

    async def terminate(
        self, athlete_id: UUID, goal_id: UUID, mode: TerminationMode
    ) -> GoalTerminationResult:
        await open_pool()
        async with get_pool().connection() as conn:
            await lock_athlete_plan(conn, athlete_id)
            async with conn.cursor() as cur:
                goal = await self._lock_goal(cur, athlete_id, goal_id)
                if goal is None:
                    return GoalTerminationResult(
                        found=False,
                        status="",
                        withdrawn_sessions=0,
                        cancelled_adjustments=0,
                    )
                withdrawn = await self._withdraw_sessions(cur, athlete_id, goal_id)
                cancelled = await self._cancel_adjustments(cur, athlete_id, goal_id)
                await self._mark_terminated(cur, athlete_id, goal_id, mode)
            _ = await bump_plan_version(conn, athlete_id)
        return GoalTerminationResult(
            found=True,
            status="abandoned",
            withdrawn_sessions=withdrawn,
            cancelled_adjustments=cancelled,
        )

    async def reactivate(self, athlete_id: UUID, goal_id: UUID) -> bool:
        """Make an abandoned goal effective again.

        The plan is not restored: its unexecuted sessions were withdrawn when
        the goal was terminated, and restoring them would silently reinstate
        prescriptions the athlete has not seen again. The athlete regenerates
        the plan from the goal page.
        """
        await open_pool()
        async with get_pool().connection() as conn:
            await lock_athlete_plan(conn, athlete_id)
            async with conn.cursor() as cur:
                await cur.execute(_RESTORE_GOAL_SQL, (athlete_id, goal_id))
                restored = await cur.fetchone() is not None
            if restored:
                _ = await bump_plan_version(conn, athlete_id)
            return restored

    async def _lock_goal(
        self, cur: AsyncCursor[DictRow], athlete_id: UUID, goal_id: UUID
    ) -> DictRow | None:
        await cur.execute(_LOCK_GOAL_SQL, (athlete_id, goal_id))
        return await cur.fetchone()

    async def _withdraw_sessions(
        self, cur: AsyncCursor[DictRow], athlete_id: UUID, goal_id: UUID
    ) -> int:
        await cur.execute(
            _WITHDRAW_SESSIONS_SQL, (athlete_id, goal_id, athlete_id, athlete_id)
        )
        row = await cur.fetchone()
        return int(row["withdrawn"]) if row is not None else 0

    async def _cancel_adjustments(
        self, cur: AsyncCursor[DictRow], athlete_id: UUID, goal_id: UUID
    ) -> int:
        await cur.execute(_CANCEL_ADJUSTMENTS_SQL, (athlete_id, athlete_id, goal_id))
        return int(cur.rowcount or 0)

    async def _mark_terminated(
        self,
        cur: AsyncCursor[DictRow],
        athlete_id: UUID,
        goal_id: UUID,
        mode: TerminationMode,
    ) -> None:
        await cur.execute(
            _MARK_TERMINATED_SQL, (mode == "remove", athlete_id, goal_id)
        )
