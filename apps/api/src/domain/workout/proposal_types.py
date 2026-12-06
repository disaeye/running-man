"""The typed values the proposal rules read and write.

A separate module so ``intensity_caps`` can describe what a readiness band
allows without importing the rules, and the rules can import both.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from domain.workout.plan_constraints import HARD_WORKOUTS
from domain.workout.proposal_rows import (
    date_value,
    int_value,
    iterable_value,
    optional_date,
    optional_datetime,
    optional_float,
    optional_int,
    optional_str,
    str_value,
)

DAYS_PER_WEEK = 7
Severity = Literal["error", "warning"]


@dataclass(frozen=True)
class ProposedSession:
    date: date
    training_type: str
    start_time: datetime | None
    duration_min: int | None
    distance_m: float | None
    event_id: str | None = None
    athlete_edited: bool = False

    @classmethod
    def from_row(cls, row: Mapping[str, object]) -> ProposedSession:
        return cls(
            date=date_value(row["date"]),
            training_type=str_value(row["training_type"]),
            start_time=optional_datetime(row.get("start_time")),
            duration_min=optional_int(row.get("duration_min")),
            distance_m=optional_float(row.get("distance_m")),
            event_id=optional_str(row.get("event_id")),
            athlete_edited=bool(row.get("athlete_edited", False)),
        )

    @property
    def is_hard(self) -> bool:
        return self.training_type in HARD_WORKOUTS


@dataclass(frozen=True)
class ProposalWindow:
    """The resulting week plus one day of context on either side."""

    week_start: date
    sessions: tuple[ProposedSession, ...]
    changed_event_ids: frozenset[str]
    user_requested_event_ids: frozenset[str] = frozenset()

    @classmethod
    def from_rows(
        cls,
        week_start: date,
        rows: Sequence[Mapping[str, object]],
        changed_event_ids: frozenset[str] = frozenset(),
        user_requested_event_ids: frozenset[str] = frozenset(),
    ) -> ProposalWindow:
        return cls(
            week_start=week_start,
            sessions=tuple(ProposedSession.from_row(row) for row in rows),
            changed_event_ids=changed_event_ids,
            user_requested_event_ids=user_requested_event_ids,
        )

    def in_week(self, day: date) -> bool:
        return self.week_start <= day < self.week_start + timedelta(days=DAYS_PER_WEEK)


@dataclass(frozen=True)
class ProposalFacts:
    week_start: date
    baseline_weekly_distance_m: float | None
    max_intensity: str
    readiness_days: frozenset[date]
    max_session_duration_min: int
    rest_days: int
    race_date: date | None

    @classmethod
    def from_mapping(cls, values: Mapping[str, object]) -> ProposalFacts:
        return cls(
            week_start=date_value(values["week_start"]),
            baseline_weekly_distance_m=optional_float(values["baseline_weekly_distance_m"]),
            max_intensity=str_value(values["max_intensity"]),
            readiness_days=frozenset(
                date_value(day) for day in iterable_value(values["readiness_days"])
            ),
            max_session_duration_min=int_value(values["max_session_duration_min"]),
            rest_days=int_value(values["rest_days"]),
            race_date=optional_date(values["race_date"]),
        )


@dataclass(frozen=True)
class RuleViolation:
    code: str
    message: str
    date: date | None
    event_id: str | None = None
    severity: Severity = "error"
