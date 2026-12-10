"""Apply the changes an athlete approved, inside the caller's transaction.

Four operations, each on one session row, each guarded by the state that makes
a row changeable (planned, not done). They follow the semantics the generator
already lives by (``plan_writes``):

* a session the athlete changed is marked ``athlete_edited`` so the next
  regeneration keeps it;
* a session the athlete removed is deleted ``'user'`` so it does not come
  back on the next regeneration;
* a session added on the athlete's behalf carries ``plan_source = 'agent'``,
  which the generator never replaces, and is an athlete edit from birth.

Nothing here validates the plan: ``proposal_validation`` does that before, and
``draft_commit`` runs it again before calling this.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from psycopg import AsyncConnection, AsyncCursor
from psycopg.rows import DictRow

from application.plan.draft_payload import validate_prescription, validate_start_time

CHANGEABLE = "athlete_id = %s AND event_id = %s AND status = 'planned' AND done = false"

_REPLACE_SQL = f"""
UPDATE training_calendar
SET workout_prescription = %s::jsonb,
    training_type = %s::jsonb ->> 'type',
    predicted_distance_m = (%s::jsonb ->> 'predicted_distance_m')::double precision,
    predicted_tss = COALESCE((%s::jsonb ->> 'predicted_tss')::double precision, predicted_tss),
    athlete_edited = true,
    revision_id = %s
WHERE {CHANGEABLE}
RETURNING event_id
"""

_RESCHEDULE_SQL = f"""
UPDATE training_calendar
SET start_time = %s, athlete_edited = true, revision_id = %s
WHERE {CHANGEABLE}
RETURNING event_id
"""

_CANCEL_SQL = f"""
UPDATE training_calendar
SET status = 'deleted', deleted_by = 'user'
WHERE {CHANGEABLE}
RETURNING event_id
"""

# The session is an athlete edit from birth: the generator only replaces its
# own untouched rows, so an agent-added session survives a regeneration.
_INSERT_SQL = """
INSERT INTO training_calendar (
    event_id, athlete_id, start_time, category, sport_type, name, predicted_tss,
    predicted_distance_m, status, done, plan_goal_id, plan_source, training_type,
    workout_prescription, athlete_edited, revision_id
) VALUES (%s, %s, %s, 'workout', %s, %s, %s, %s, 'planned', false, %s, 'agent', %s,
          %s::jsonb, true, %s)
ON CONFLICT (event_id) DO NOTHING
RETURNING event_id
"""


@dataclass(frozen=True)
class ReplaceChange:
    event_id: str
    prescription: dict[str, object]


@dataclass(frozen=True)
class RescheduleChange:
    event_id: str
    start_time: datetime


@dataclass(frozen=True)
class CancelChange:
    event_id: str


@dataclass(frozen=True)
class AddChange:
    event_id: str
    start_time: datetime
    name: str
    sport_type: str
    training_type: str
    prescription: dict[str, object]


PlanChange = ReplaceChange | RescheduleChange | CancelChange | AddChange


def validate_plan_changes(changes: Sequence[PlanChange]) -> None:
    """Reject malformed or ambiguous drafts before rules, preview, or writes."""
    seen: set[str] = set()
    for change in changes:
        if not change.event_id or change.event_id in seen:
            raise ValueError(f"event_id 重复或为空：{change.event_id}")
        seen.add(change.event_id)
        if isinstance(change, ReplaceChange):
            validate_prescription(change.prescription)
        if isinstance(change, AddChange):
            validate_start_time(change.start_time)
            validate_prescription(change.prescription, change.training_type)
        if isinstance(change, RescheduleChange):
            validate_start_time(change.start_time)


@dataclass(frozen=True)
class ChangeOutcome:
    event_id: str
    applied: bool


async def apply_changes(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    changes: list[PlanChange],
    revision_id: UUID,
) -> list[ChangeOutcome]:
    """Apply every change in order; one that finds no changeable row reports False."""
    validate_plan_changes(changes)
    outcomes: list[ChangeOutcome] = []
    for change in changes:
        outcomes.append(await _apply(conn, athlete_id, goal_id, change, revision_id))
    return outcomes


async def _apply(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    change: PlanChange,
    revision_id: UUID,
) -> ChangeOutcome:
    match change:
        case ReplaceChange():
            return await _replace(conn, athlete_id, change, revision_id)
        case RescheduleChange():
            return await _reschedule(conn, athlete_id, change, revision_id)
        case CancelChange():
            return await _cancel(conn, athlete_id, change)
        case AddChange():
            return await _add(conn, athlete_id, goal_id, change, revision_id)


async def _replace(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    change: ReplaceChange,
    revision_id: UUID,
) -> ChangeOutcome:
    payload = json.dumps(change.prescription, ensure_ascii=True)
    async with conn.cursor() as cur:
        _ = await cur.execute(
            _REPLACE_SQL,
            (payload, payload, payload, payload, revision_id, athlete_id, change.event_id),
        )
        return await _outcome(cur, change.event_id)


async def _reschedule(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    change: RescheduleChange,
    revision_id: UUID,
) -> ChangeOutcome:
    async with conn.cursor() as cur:
        _ = await cur.execute(
            _RESCHEDULE_SQL, (change.start_time, revision_id, athlete_id, change.event_id)
        )
        return await _outcome(cur, change.event_id)


async def _cancel(
    conn: AsyncConnection[DictRow], athlete_id: UUID, change: CancelChange
) -> ChangeOutcome:
    async with conn.cursor() as cur:
        _ = await cur.execute(_CANCEL_SQL, (athlete_id, change.event_id))
        return await _outcome(cur, change.event_id)


async def _add(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    change: AddChange,
    revision_id: UUID,
) -> ChangeOutcome:
    prescription = change.prescription
    async with conn.cursor() as cur:
        _ = await cur.execute(
            _INSERT_SQL,
            (
                change.event_id,
                athlete_id,
                change.start_time,
                change.sport_type,
                change.name,
                _number(prescription.get("predicted_tss")),
                _number(prescription.get("predicted_distance_m")),
                goal_id,
                change.training_type,
                json.dumps(prescription, ensure_ascii=True),
                revision_id,
            ),
        )
        return await _outcome(cur, change.event_id)


async def _outcome(cur: AsyncCursor[DictRow], event_id: str) -> ChangeOutcome:
    row = await cur.fetchone()
    return ChangeOutcome(event_id, applied=row is not None)


def _number(value: object) -> float | None:
    if isinstance(value, int | float) and not isinstance(value, bool):
        return float(value)
    return None
