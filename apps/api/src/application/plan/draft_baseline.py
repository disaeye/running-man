"""Optimistic concurrency baseline capture and verification for plan drafts."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_changes import (
    CancelChange,
    PlanChange,
    ReplaceChange,
    RescheduleChange,
)
from application.plan.draft_errors import DraftStaleError

_BASELINE_SQL = """
SELECT * FROM training_calendar
WHERE athlete_id = %s AND event_id = ANY(%s)
"""


def _uuid(value: object) -> UUID | None:
    return UUID(str(value)) if value is not None else None


def _content_digest(row: DictRow) -> str:
    fields = (
        "name",
        "category",
        "sport_type",
        "plan_goal_id",
        "plan_source",
        "workout_xml",
        "deleted_by",
        "training_type",
        "predicted_tss",
        "predicted_distance_m",
        "workout_prescription",
    )
    raw = json.dumps(
        {field: row[field] for field in fields},
        sort_keys=True,
        ensure_ascii=True,
        default=str,
    ).encode("utf-8")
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
        rows = await load_calendar_rows(conn, athlete_id, event_ids, lock=False)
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


async def load_calendar_rows(
    conn: AsyncConnection[DictRow], athlete_id: UUID, event_ids: Sequence[str], *, lock: bool
) -> list[DictRow]:
    if not event_ids:
        return []
    async with conn.cursor() as cur:
        _ = await cur.execute(
            _BASELINE_SQL + (" FOR UPDATE" if lock else ""),
            (athlete_id, list(event_ids)),
        )
        return list(await cur.fetchall())


def superseded_event_ids(changes: Sequence[PlanChange]) -> list[str]:
    return [
        change.event_id
        for change in changes
        if isinstance(change, ReplaceChange | CancelChange | RescheduleChange)
    ]


async def assert_baseline(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    changes: Sequence[PlanChange],
    baseline: Sequence[BaselineRow],
) -> list[dict[str, object]]:
    """Every session a change rewrites must have been previewed and still match."""
    previewed = {row.event_id for row in baseline}
    unpreviewed = sorted(
        change.event_id
        for change in changes
        if isinstance(change, ReplaceChange | RescheduleChange | CancelChange)
        and change.event_id not in previewed
    )
    if unpreviewed:
        raise DraftStaleError(
            f"草稿改动了未经预览的课表事件：{', '.join(unpreviewed)}，请重新预览"
        )
    ids = [row.event_id for row in baseline]
    rows = await load_calendar_rows(conn, athlete_id, ids, lock=True)
    current = {str(row["event_id"]): row for row in rows}
    for expected in baseline:
        row = current.get(expected.event_id)
        if row is None or not expected.matches(row):
            raise DraftStaleError(f"课表事件 {expected.event_id} 在预览后发生了变化，请重新预览")
    return [dict(current[event_id]) for event_id in superseded_event_ids(changes)]
