"""Writing a generated plan: replacing the old plan, the phases and the sessions.

Three writes that belong to one operation, so they share one transaction:

* the sessions the new plan does not contain are called off,
* the phases that are no longer in force are retired,
* the new sessions are written and stamped with the plan revision.

Two rules the old code broke:

* the plan revision was written through its own connection, so a failure
  after that left a revision recording a plan nobody had. Everything here
  runs on the caller's connection and commits once.
* a session the athlete deleted came back on the next regeneration, because
  the delete and the regeneration did not know about each other. A session
  the athlete deleted stays deleted; the preview reports it as kept, so the
  previewed count and the written count agree.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

# The sessions the new plan no longer contains are called off rather than
# deleted: the plan changed, the session did not disappear. ``deleted_by``
# records who called it off, so a session the athlete deleted is never
# mistaken for one the plan replaced.
_REPLACE_SESSIONS_SQL = """
UPDATE training_calendar
SET status = 'deleted',
    deleted_by = 'system'
WHERE athlete_id = %s AND plan_goal_id = %s AND plan_source = 'generator'
  AND athlete_edited = false AND done = false AND status = 'planned'
  AND start_time > %s AND event_id <> ALL(%s)
"""

_REPLACE_ALL_SESSIONS_SQL = """
UPDATE training_calendar
SET status = 'deleted',
    deleted_by = 'system'
WHERE athlete_id = %s AND plan_goal_id = %s AND plan_source = 'generator'
  AND athlete_edited = false AND done = false AND status = 'planned'
  AND start_time > %s
"""

# A phase that is replaced by a phase of the same name keeps its row, so the
# milestones that point at it keep pointing at the phase they describe.
_INSERT_EVENT_SQL = """
INSERT INTO training_calendar (
    event_id, athlete_id, start_time, category, sport_type, name, predicted_tss,
    predicted_distance_m, status, done, plan_goal_id, plan_source, training_type,
    workout_prescription, athlete_edited, revision_id
) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'planned', false, %s, %s, %s, %s::jsonb, false, %s)
ON CONFLICT (event_id) DO UPDATE SET
    start_time = EXCLUDED.start_time,
    sport_type = EXCLUDED.sport_type,
    name = EXCLUDED.name,
    predicted_tss = EXCLUDED.predicted_tss,
    predicted_distance_m = EXCLUDED.predicted_distance_m,
    category = EXCLUDED.category,
    plan_goal_id = EXCLUDED.plan_goal_id,
    plan_source = EXCLUDED.plan_source,
    training_type = EXCLUDED.training_type,
    workout_prescription = EXCLUDED.workout_prescription,
    revision_id = EXCLUDED.revision_id,
    status = 'planned',
    deleted_by = NULL
WHERE training_calendar.athlete_id = EXCLUDED.athlete_id
  AND training_calendar.plan_goal_id = EXCLUDED.plan_goal_id
  AND training_calendar.plan_source = 'generator'
  AND training_calendar.athlete_edited = false
  AND training_calendar.done = false
  AND training_calendar.start_time > now()
  -- 上一版计划作废的课（deleted_by='system'）被新计划再次排到时就回来；
  -- 运动员自己删掉的课（deleted_by='user'）不回来：它在生成前就被排除，
  -- 根本不会走到这条写入。
  AND (
    training_calendar.status = 'planned'
    OR (
      training_calendar.status = 'deleted'
      AND training_calendar.deleted_by IS DISTINCT FROM 'user'
    )
    -- 目标被放弃时撤下的课，在目标重新启用并重新生成计划时回来：
    -- 撤课是系统的决定，不是运动员的。
    OR (
      training_calendar.status = 'cancelled'
      AND training_calendar.deleted_by = 'goal_terminated'
    )
  )
"""


async def replace_future_generated_plan(
    athlete_id: UUID,
    goal_id: UUID,
    now: datetime,
    today: date,
    events: list[dict[str, object]],
    db_conn: AsyncConnection[DictRow],
) -> None:
    """Call off the future sessions the new plan does not contain."""
    replacement_ids = [str(event["event_id"]) for event in events]
    async with db_conn.cursor() as cur:
        if replacement_ids:
            _ = await cur.execute(
                _REPLACE_SESSIONS_SQL,
                (athlete_id, goal_id, now, replacement_ids),
            )
        else:
            _ = await cur.execute(_REPLACE_ALL_SESSIONS_SQL, (athlete_id, goal_id, now))


async def insert_events(
    events: list[dict[str, object]],
    db_conn: AsyncConnection[DictRow],
    revision_id: UUID | None = None,
) -> int:
    """Write the sessions of the new plan and stamp them with its revision."""
    inserted = 0
    async with db_conn.cursor() as cur:
        for event in events:
            _ = await cur.execute(
                _INSERT_EVENT_SQL,
                (
                    event["event_id"],
                    event["athlete_id"],
                    event["start_time"],
                    event.get("category", "workout"),
                    event["sport_type"],
                    event["name"],
                    event["predicted_tss"],
                    event.get("predicted_distance_m"),
                    event["plan_goal_id"],
                    event["plan_source"],
                    event["training_type"],
                    json.dumps(event["workout_prescription"], ensure_ascii=True),
                    revision_id,
                ),
            )
            inserted += cur.rowcount
    return inserted
