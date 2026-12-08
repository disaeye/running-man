"""Commit a draft the athlete approved: once, on a matching baseline, only if valid.

This is the second phase of the two-phase plan change. The agent wrote a
draft and showed the athlete a diff; this is what happens when they approve
it. Three guarantees, in order:

* **Once.** The revision row carries the draft id under a unique key. A
  repeated commit finds the key taken and returns the first revision instead
  of writing the plan again.
* **Unchanged.** Every session the draft touched is compared with the state
  the athlete saw in the preview. Anything else is stale: the athlete needs a
  new preview, never a surprise.
* **Valid.** The rules run once more before anything is written. Whether or
  not the model checked its proposal, nothing reaches the calendar that the
  generator itself would never produce.

Everything runs on the caller's connection. A failure before the final
commit rolls back the revision row with everything else, so a rejected or
stale draft leaves no trace.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.events.outbox import record_domain_event
from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    PlanChange,
    ReplaceChange,
    RescheduleChange,
    apply_changes,
)
from application.plan.draft_errors import DraftConflictError, DraftStaleError
from application.plan.proposal_validation import validate_changes
from domain.generated.agent_events import DomainEvent
from domain.workout.proposal_rules import RuleViolation
from infrastructure.repositories.plan_adjustments import PlanAdjustmentRepo
from infrastructure.repositories.plan_revisions import PlanRevisionRepo

REASON_PREFIX = "agent_draft:"

_BASELINE_SQL = """
SELECT event_id, revision_id, status, done, athlete_edited, start_time,
       name, training_type, predicted_tss, predicted_distance_m, workout_prescription
FROM training_calendar
WHERE athlete_id = %s AND event_id = ANY(%s)
"""


def _content_digest(row: DictRow) -> str:
    payload = {
        "name": row["name"],
        "training_type": row["training_type"],
        "predicted_tss": row["predicted_tss"],
        "predicted_distance_m": row["predicted_distance_m"],
        "workout_prescription": row["workout_prescription"],
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


@dataclass(frozen=True)
class BaselineRow:
    """One session as the athlete saw it in the preview."""

    event_id: str
    revision_id: UUID | None
    status: str
    done: bool
    athlete_edited: bool
    start_time: datetime
    content_digest: str = ""

    @classmethod
    async def capture(
        cls, conn: AsyncConnection[DictRow], athlete_id: UUID, event_ids: Sequence[str]
    ) -> list[BaselineRow]:
        """The baseline to store with a draft, read without locking."""
        rows = await _load_rows(conn, athlete_id, event_ids, lock=False)
        return [cls.from_row(row) for row in rows]

    @classmethod
    def from_row(cls, row: DictRow) -> BaselineRow:
        start_time = row["start_time"]
        if not isinstance(start_time, datetime):
            raise TypeError("training_calendar.start_time must be a datetime")
        return cls(
            str(row["event_id"]),
            _uuid(row["revision_id"]),
            str(row["status"]),
            bool(row["done"]),
            bool(row["athlete_edited"]),
            start_time,
            _content_digest(row),
        )

    def matches(self, row: DictRow) -> bool:
        return (
            self.status == row["status"]
            and self.done == bool(row["done"])
            and self.athlete_edited == bool(row["athlete_edited"])
            and self.start_time == row["start_time"]
            and self.revision_id == _uuid(row["revision_id"])
            and self.content_digest == _content_digest(row)
        )


@dataclass(frozen=True)
class CommitReceipt:
    revision_id: UUID
    created: bool
    warnings: list[RuleViolation]


async def commit_plan_draft(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    draft_id: UUID,
    changes: Sequence[PlanChange],
    baseline: Sequence[BaselineRow],
    *,
    target_day: date | None = None,
    user_requested_event_ids: frozenset[str] = frozenset(),
) -> CommitReceipt:
    """Apply the approved changes; the caller owns the transaction until here."""
    events = [change_payload(change) for change in changes]
    reason = f"{REASON_PREFIX}{draft_id}"
    revision_id = await PlanRevisionRepo().insert_if_new(
        athlete_id, goal_id, reason, events, [], draft_id, conn
    )
    if revision_id is None:
        existing = await _existing_revision(conn, athlete_id, draft_id)
        return CommitReceipt(existing, created=False, warnings=[])

    await _assert_baseline(conn, athlete_id, changes, baseline)
    verdict = await validate_changes(
        conn,
        athlete_id,
        goal_id,
        changes,
        target_day=target_day,
        user_requested_event_ids=user_requested_event_ids,
    )
    if not verdict.ok:
        raise DraftConflictError(verdict.violations)
    await _apply_and_close(conn, athlete_id, goal_id, changes, draft_id, revision_id)
    warnings = [v for v in verdict.violations if v.severity == "warning"]
    return CommitReceipt(revision_id, created=True, warnings=warnings)


def change_payload(change: PlanChange) -> dict[str, object]:
    """A change as the revision snapshot records it."""
    match change:
        case ReplaceChange():
            return {
                "op": "replace",
                "event_id": change.event_id,
                "prescription": change.prescription,
            }
        case RescheduleChange():
            return {
                "op": "reschedule",
                "event_id": change.event_id,
                "start_time": change.start_time.isoformat(),
            }
        case CancelChange():
            return {"op": "cancel", "event_id": change.event_id}
        case AddChange():
            return {
                "op": "add",
                "event_id": change.event_id,
                "start_time": change.start_time.isoformat(),
                "name": change.name,
                "sport_type": change.sport_type,
                "training_type": change.training_type,
                "prescription": change.prescription,
            }


async def _existing_revision(
    conn: AsyncConnection[DictRow], athlete_id: UUID, draft_id: UUID
) -> UUID:
    existing = await PlanRevisionRepo().find_by_agent_draft(athlete_id, draft_id, conn)
    if existing is None:
        raise DraftStaleError("这份草稿正在被另一个确认处理，请稍后重试")
    return existing


async def _assert_baseline(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    changes: Sequence[PlanChange],
    baseline: Sequence[BaselineRow],
) -> None:
    """Every session a change rewrites must have been previewed and still match.

    The baseline is the optimistic lock: it is what the athlete saw. A change
    aimed at a session outside it was never shown, so the lock would not bind
    it at all — an empty baseline would unlock every session in the plan.
    Added sessions are new and have no prior row to have previewed.
    """
    previewed = {row.event_id for row in baseline}
    unpreviewed = sorted(
        change.event_id
        for change in changes
        if isinstance(change, ReplaceChange | RescheduleChange | CancelChange)
        and change.event_id not in previewed
    )
    if unpreviewed:
        raise DraftStaleError(f"草稿改动了未经预览的课表事件：{', '.join(unpreviewed)}，请重新预览")
    ids = [row.event_id for row in baseline]
    rows = await _load_rows(conn, athlete_id, ids, lock=True)
    current = {str(row["event_id"]): row for row in rows}
    for expected in baseline:
        row = current.get(expected.event_id)
        if row is None or not expected.matches(row):
            raise DraftStaleError(f"课表事件 {expected.event_id} 在预览后发生了变化，请重新预览")


async def _apply_and_close(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    changes: Sequence[PlanChange],
    draft_id: UUID,
    revision_id: UUID,
) -> None:
    outcomes = await apply_changes(conn, athlete_id, goal_id, list(changes), revision_id)
    unapplied = [outcome.event_id for outcome in outcomes if not outcome.applied]
    if unapplied:
        raise DraftStaleError(f"课表事件在提交时已不可修改：{', '.join(unapplied)}")
    await PlanAdjustmentRepo().apply_for_events(
        conn, athlete_id, _superseded_event_ids(changes), draft_id
    )
    await record_domain_event(
        conn,
        athlete_id,
        DomainEvent.PLAN_COMMITTED,
        {"draft_id": str(draft_id), "revision_id": str(revision_id)},
    )
    await conn.commit()


async def _load_rows(
    conn: AsyncConnection[DictRow], athlete_id: UUID, event_ids: Sequence[str], *, lock: bool
) -> list[DictRow]:
    if not event_ids:
        return []
    async with conn.cursor() as cur:
        _ = await cur.execute(
            _BASELINE_SQL + (" FOR UPDATE" if lock else ""), (athlete_id, list(event_ids))
        )
        return list(await cur.fetchall())


def _superseded_event_ids(changes: Sequence[PlanChange]) -> list[str]:
    return [
        change.event_id
        for change in changes
        if isinstance(change, ReplaceChange | CancelChange | RescheduleChange)
    ]


def _uuid(value: object) -> UUID | None:
    return UUID(str(value)) if value is not None else None
