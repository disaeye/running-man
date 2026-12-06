"""The resulting calendar a proposal would produce, judged week by week.

A change set is a handful of edits; the rules judge whole weeks. This module
reads the sessions around the edits, applies the edits in memory, and hands
the domain a window per touched week (each with one day of context on either
side, so a Sunday/Monday pair of hard sessions is seen for what it is).
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    PlanChange,
    ReplaceChange,
    RescheduleChange,
)
from application.plan.draft_errors import DraftMissingError
from domain.time import local_day
from domain.workout.proposal_rules import ProposalWindow

CONTEXT_DAYS = 1
DAYS_PER_WEEK = 7

_ROW_SQL = """
SELECT event_id, start_time, training_type, predicted_distance_m,
       workout_prescription, athlete_edited
FROM training_calendar
WHERE athlete_id = %s AND status = 'planned' AND done = false
"""


@dataclass(frozen=True)
class SessionRow:
    event_id: str
    date: date
    start_time: datetime
    training_type: str
    duration_min: int | None
    distance_m: float | None
    athlete_edited: bool

    def as_session(self) -> dict[str, object]:
        return {
            "date": self.date,
            "start_time": self.start_time,
            "training_type": self.training_type,
            "duration_min": self.duration_min,
            "distance_m": self.distance_m,
            "event_id": self.event_id,
            "athlete_edited": self.athlete_edited,
        }


async def load_target_rows(
    conn: AsyncConnection[DictRow], athlete_id: UUID, changes: Sequence[PlanChange], tz: ZoneInfo
) -> dict[str, SessionRow]:
    """The rows replace/reschedule/cancel act on, by event id."""
    ids = sorted(
        change.event_id
        for change in changes
        if isinstance(change, ReplaceChange | RescheduleChange | CancelChange)
    )
    if not ids:
        return {}
    async with conn.cursor() as cur:
        _ = await cur.execute(_ROW_SQL + " AND event_id = ANY(%s)", (athlete_id, ids))
        rows = await cur.fetchall()
    by_id = {row.event_id: row for row in (_row(values, tz) for values in rows)}
    missing = set(ids) - set(by_id)
    if missing:
        raise DraftMissingError(f"找不到课表事件：{', '.join(sorted(missing))}")
    return by_id


async def load_span_rows(
    conn: AsyncConnection[DictRow], athlete_id: UUID, start: date, end: date, tz: ZoneInfo
) -> list[SessionRow]:
    """Every still-planned session from ``start`` to ``end`` (athlete-local days)."""
    async with conn.cursor() as cur:
        _ = await cur.execute(
            _ROW_SQL
            + " AND (start_time AT TIME ZONE %s)::date BETWEEN %s AND %s "
            "ORDER BY start_time",
            (athlete_id, tz.key, start, end),
        )
        rows = await cur.fetchall()
    return [_row(row, tz) for row in rows]


def affected_weeks(
    today: date, targets: Iterable[SessionRow], changes: Sequence[PlanChange], tz: ZoneInfo
) -> set[date]:
    mondays = {_monday(today)} | {_monday(row.date) for row in targets}
    for change in changes:
        if isinstance(change, RescheduleChange | AddChange):
            mondays.add(_monday(local_day(change.start_time, tz.key)))
    return mondays


def apply_in_memory(
    rows: list[SessionRow],
    targets: dict[str, SessionRow],
    changes: Sequence[PlanChange],
    tz: ZoneInfo,
) -> list[SessionRow]:
    """The sessions that would exist if every change went through."""
    by_id = {row.event_id: row for row in rows}
    for target in targets.values():
        by_id.setdefault(target.event_id, target)
    for change in changes:
        by_id = _apply(by_id, change, tz)
    return sorted(by_id.values(), key=lambda row: row.start_time)


def windows_for(
    weeks: Iterable[date],
    rows: Sequence[SessionRow],
    changed: frozenset[str],
    requested: frozenset[str],
) -> list[ProposalWindow]:
    return [
        ProposalWindow.from_rows(
            week,
            [row.as_session() for row in rows if _in_window(row.date, week)],
            changed,
            requested,
        )
        for week in sorted(weeks)
    ]


def span_for(weeks: Iterable[date]) -> tuple[date, date]:
    mondays = sorted(weeks)
    return mondays[0] - timedelta(days=CONTEXT_DAYS), mondays[-1] + timedelta(
        days=DAYS_PER_WEEK + CONTEXT_DAYS
    )


def _apply(
    by_id: dict[str, SessionRow], change: PlanChange, tz: ZoneInfo
) -> dict[str, SessionRow]:
    match change:
        case ReplaceChange():
            replaced = _replaced(by_id[change.event_id], change.prescription)
            return by_id | {change.event_id: replaced}
        case RescheduleChange():
            moved = replace(
                by_id[change.event_id],
                start_time=change.start_time,
                date=local_day(change.start_time, tz.key),
            )
            return by_id | {change.event_id: moved}
        case CancelChange():
            return {key: row for key, row in by_id.items() if key != change.event_id}
        case AddChange():
            added = SessionRow(
                change.event_id,
                local_day(change.start_time, tz.key),
                change.start_time,
                change.training_type,
                _int(change.prescription.get("duration_min")),
                _float(change.prescription.get("predicted_distance_m")),
                False,
            )
            return by_id | {change.event_id: added}


def _in_window(day: date, week: date) -> bool:
    start = week - timedelta(days=CONTEXT_DAYS)
    end = week + timedelta(days=DAYS_PER_WEEK + CONTEXT_DAYS)
    return start <= day < end


def _replaced(row: SessionRow, prescription: dict[str, object]) -> SessionRow:
    return replace(
        row,
        training_type=str(prescription.get("type") or row.training_type),
        duration_min=_int(prescription.get("duration_min")),
        distance_m=_float(prescription.get("predicted_distance_m")),
    )


def _row(values: DictRow, tz: ZoneInfo) -> SessionRow:
    prescription = values["workout_prescription"]
    duration = prescription.get("duration_min") if isinstance(prescription, dict) else None
    start_time = values["start_time"]
    if not isinstance(start_time, datetime):
        raise TypeError("training_calendar.start_time must be a datetime")
    return SessionRow(
        str(values["event_id"]),
        local_day(start_time, tz.key),
        start_time,
        str(values["training_type"] or "easy"),
        _int(duration),
        _float(values["predicted_distance_m"]),
        bool(values["athlete_edited"]),
    )


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _int(value: object) -> int | None:
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def _float(value: object) -> float | None:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None
