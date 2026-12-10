"""Read what a proposal is judged against, then judge it.

The facts come from the same places the generator and the Today page read:
recent running distance for the volume baseline, the athlete's settings for
rest days and the session cap, today's readiness for the intensity cap, the
goal for the race date. A fact that is missing is not invented: the validator
says so in a note and judges what it can.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date
from uuid import UUID
from zoneinfo import ZoneInfo

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.insights.service import readiness_inputs
from application.plan.draft_changes import PlanChange, validate_plan_changes
from application.plan.draft_errors import DraftMissingError
from application.plan.draft_receipts import freeze_changes
from application.plan.plan_context_io import load_goal
from application.plan.plan_inputs import athlete_settings, recent_weekly_run_distance
from application.plan.proposal_missing_evidence import missing_evidence_violations
from application.plan.proposal_window import (
    SessionRow,
    affected_weeks,
    apply_in_memory,
    load_span_rows,
    load_target_rows,
    span_for,
    windows_for,
)
from domain.insights.readiness import compute_readiness
from domain.time import resolve_zone, today_in_zone
from domain.workout.proposal_rules import (
    ProposalFacts,
    ProposedSession,
    RuleViolation,
    edited_touch_violations,
    validate_proposal,
)

DAYS_PER_WEEK = 7
UNKNOWN_INTENSITY = "unknown"
NO_BASELINE_NOTE = "近期跑步记录不足，未校验周跑量"
NO_READINESS_NOTE = "恢复度数据不足，未按恢复度限制当日强度"


@dataclass(frozen=True)
class ProposalVerdict:
    violations: list[RuleViolation]
    facts: ProposalFacts
    notes: list[str]

    @property
    def ok(self) -> bool:
        """No hard violation; warnings still reach the athlete."""
        return not any(violation.severity == "error" for violation in self.violations)

    def to_payload(self) -> dict[str, object]:
        return {
            "ok": self.ok,
            "violations": [violation_payload(violation) for violation in self.violations],
            "notes": list(self.notes),
        }


def violation_payload(violation: RuleViolation) -> dict[str, object]:
    return {
        "code": violation.code,
        "message": violation.message,
        "date": violation.date.isoformat() if violation.date is not None else None,
        "event_id": violation.event_id,
        "severity": violation.severity,
    }


async def validate_changes(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    changes: Sequence[PlanChange],
    *,
    target_day: date | None = None,
    user_requested_event_ids: frozenset[str] = frozenset(),
    require_evidence_for_load_increase: bool = False,
) -> ProposalVerdict:
    """Judge a change set against the athlete's facts, week by touched week."""
    validate_plan_changes(changes)
    changes = freeze_changes(changes)
    settings = await athlete_settings(athlete_id, conn)
    tz = resolve_zone(settings.timezone)
    today = target_day or today_in_zone(settings.timezone)
    notes: list[str] = []
    baseline = await _baseline_distance(conn, athlete_id, today, notes)
    intensity, readiness_days = await _readiness_cap(conn, athlete_id, today, notes)
    race_date = await _race_date(conn, athlete_id, goal_id)
    targets = await load_target_rows(conn, athlete_id, changes, tz)
    weeks = affected_weeks(today, targets.values(), changes, tz)
    start, end = span_for(weeks)
    existing = await load_span_rows(conn, athlete_id, start, end, tz)
    rows = apply_in_memory(existing, targets, changes, tz)
    facts = ProposalFacts(
        week_start=min(weeks),
        baseline_weekly_distance_m=baseline,
        max_intensity=intensity,
        readiness_days=readiness_days,
        max_session_duration_min=settings.max_session_duration_min,
        rest_days=DAYS_PER_WEEK - settings.weekly_training_days,
        race_date=race_date,
    )
    changed = frozenset(change.event_id for change in changes)
    violations = _judge(weeks, rows, targets, changed, user_requested_event_ids, facts)
    if require_evidence_for_load_increase:
        extra = missing_evidence_violations(weeks, existing, rows, targets, facts, today)
        if extra:
            seen: dict[tuple[object, ...], RuleViolation] = {}
            for item in [*violations, *extra]:
                _keep_once(seen, item)
            violations = sorted(seen.values(), key=lambda item: (item.code, item.date or date.min))
    return ProposalVerdict(violations, facts, notes)


def _judge(
    weeks: set[date],
    rows: list[SessionRow],
    targets: dict[str, SessionRow],
    changed: frozenset[str],
    requested: frozenset[str],
    facts: ProposalFacts,
) -> list[RuleViolation]:
    # A hard Sunday session sits in two windows (as context of the next week);
    # the same finding is reported once.
    seen: dict[tuple[object, ...], RuleViolation] = {}
    for window in windows_for(weeks, rows, changed, requested):
        week_facts = replace(facts, week_start=window.week_start)
        for violation in validate_proposal(window, week_facts):
            _keep_once(seen, violation)
    # A cancelled session is gone from the resulting week; touching an edited
    # one must still be flagged, so the rule also runs over the target rows.
    touched = (ProposedSession.from_row(row.as_session()) for row in targets.values())
    for violation in edited_touch_violations(touched, changed, requested):
        _keep_once(seen, violation)
    return sorted(seen.values(), key=lambda item: (item.code, item.date or date.min))


def _keep_once(seen: dict[tuple[object, ...], RuleViolation], violation: RuleViolation) -> None:
    key = (violation.code, violation.date, violation.event_id, violation.message)
    seen.setdefault(key, violation)


async def _resulting_calendar(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    targets: dict[str, SessionRow],
    changes: Sequence[PlanChange],
    tz: ZoneInfo,
    weeks: set[date],
) -> list[SessionRow]:
    start, end = span_for(weeks)
    existing = await load_span_rows(conn, athlete_id, start, end, tz)
    return apply_in_memory(existing, targets, changes, tz)


async def _baseline_distance(
    conn: AsyncConnection[DictRow], athlete_id: UUID, today: date, notes: list[str]
) -> float | None:
    try:
        distance, _active_weeks = await recent_weekly_run_distance(athlete_id, today, conn)
    except ValueError:
        notes.append(NO_BASELINE_NOTE)
        return None
    return distance


async def _readiness_cap(
    conn: AsyncConnection[DictRow], athlete_id: UUID, today: date, notes: list[str]
) -> tuple[str, frozenset[date]]:
    wellness, loads = await readiness_inputs(athlete_id, today, conn)
    readiness = compute_readiness(today, wellness, loads)
    if not bool(readiness["data_sufficient"]):
        notes.append(NO_READINESS_NOTE)
        return UNKNOWN_INTENSITY, frozenset()
    return str(readiness["max_intensity"]), frozenset({today})


async def _race_date(
    conn: AsyncConnection[DictRow], athlete_id: UUID, goal_id: UUID
) -> date | None:
    try:
        goal = await load_goal(athlete_id, goal_id, conn)
    except ValueError as error:
        raise DraftMissingError(str(error)) from error
    target = goal.get("target_date")
    return target if isinstance(target, date) and goal.get("type") == "event" else None
