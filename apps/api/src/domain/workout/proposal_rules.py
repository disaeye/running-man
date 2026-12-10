"""Deterministic review of a proposed change to the training calendar.

The agent proposes; this module judges. Everything here is a pure function of
the resulting week and a handful of athlete facts, so a proposal that breaks a
rule is rejected for a stated reason, never silently reshaped. The generator
arranges weeks around the same constraints (``plan_constraints``), which is
why a plan it would never produce is also one the validator never accepts.

The window covers the week plus the day on either side, so a hard session on
Sunday and another on Monday are seen as 24 hours apart even though they sit
in different weeks. The types live in ``proposal_types``; what a readiness
band allows lives in ``intensity_caps``.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, timedelta
from itertools import pairwise
from typing import Final

from domain.workout.intensity_caps import cap_for
from domain.workout.plan_constraints import PROGRESSION_CAP
from domain.workout.proposal_types import (
    DAYS_PER_WEEK,
    ProposalFacts,
    ProposalWindow,
    ProposedSession,
    RuleViolation,
)

HARD_SESSION_GAP: Final = timedelta(hours=48)
RACE_WEEK: Final = timedelta(days=7)

__all__ = [
    "HARD_SESSION_GAP",
    "RACE_WEEK",
    "ProposalFacts",
    "ProposalWindow",
    "ProposedSession",
    "RuleViolation",
    "edited_touch_violations",
    "validate_proposal",
]


def validate_proposal(window: ProposalWindow, facts: ProposalFacts) -> list[RuleViolation]:
    """Every rule the proposed week breaks, sorted by code then date."""
    violations = [
        *_volume_jump(window, facts),
        *_hard_spacing(window),
        *_readiness_cap(window, facts),
        *_duration_cap(window, facts),
        *_rest_floor(window, facts),
        *_race_week(window, facts),
        *_edited_touched(window),
    ]
    return sorted(violations, key=lambda item: (item.code, item.date or date.min))


def _volume_jump(window: ProposalWindow, facts: ProposalFacts) -> list[RuleViolation]:
    baseline = facts.baseline_weekly_distance_m
    if baseline is None or baseline <= 0:
        return []
    week_distance = sum(s.distance_m or 0.0 for s in window.sessions if window.in_week(s.date))
    if week_distance <= baseline * PROGRESSION_CAP:
        return []
    return [
        RuleViolation(
            "weekly_volume_jump",
            f"本周计划跑量 {week_distance / 1000:.1f} 公里，超过近期基线 "
            f"{baseline / 1000:.1f} 公里的 {PROGRESSION_CAP:g} 倍上限",
            None,
        )
    ]


def _hard_spacing(window: ProposalWindow) -> list[RuleViolation]:
    dated = sorted(
        ((s.start_time, s) for s in window.sessions if s.is_hard and s.start_time is not None),
        key=lambda item: item[0],
    )
    return [
        _spacing_violation(first[1], second[1], second[0] - first[0])
        for first, second in pairwise(dated)
        if second[0] - first[0] < HARD_SESSION_GAP
    ]


def _spacing_violation(
    first: ProposedSession, second: ProposedSession, gap: timedelta
) -> RuleViolation:
    hours = gap.total_seconds() / 3600
    limit = HARD_SESSION_GAP.total_seconds() / 3600
    return RuleViolation(
        "hard_session_spacing",
        f"高强度课 {first.training_type} 与 {second.training_type} "
        f"间隔 {hours:g} 小时，少于 {limit:g} 小时",
        None,
    )


def _readiness_cap(window: ProposalWindow, facts: ProposalFacts) -> list[RuleViolation]:
    capped = (
        cap_for(session, facts.max_intensity)
        for session in window.sessions
        if session.date in facts.readiness_days
    )
    return [violation for violation in capped if violation is not None]


def _duration_cap(window: ProposalWindow, facts: ProposalFacts) -> list[RuleViolation]:
    return [
        RuleViolation(
            "session_duration_cap",
            f"{s.date.isoformat()} {s.training_type} 时长 {s.duration_min} 分钟，"
            f"超过运动员设置的 {facts.max_session_duration_min} 分钟",
            s.date,
            s.event_id,
        )
        for s in window.sessions
        if s.duration_min is not None and s.duration_min > facts.max_session_duration_min
    ]


def _rest_floor(window: ProposalWindow, facts: ProposalFacts) -> list[RuleViolation]:
    training_days = {
        s.date for s in window.sessions if window.in_week(s.date) and s.training_type != "rest"
    }
    rest_days = DAYS_PER_WEEK - len(training_days)
    if rest_days >= max(facts.rest_days - 1, 0):
        return []
    return [
        RuleViolation(
            "rest_day_floor",
            f"本周只休息 {rest_days} 天，少于运动员设置的 {facts.rest_days} 天休息日",
            None,
            severity="warning",
        )
    ]


def _race_week(window: ProposalWindow, facts: ProposalFacts) -> list[RuleViolation]:
    if facts.race_date is None:
        return []
    race = facts.race_date
    return [
        RuleViolation(
            "race_week_hard",
            f"比赛前 {(race - s.date).days} 天仍有高强度课 {s.training_type}",
            s.date,
            s.event_id,
            "warning",
        )
        for s in window.sessions
        if s.is_hard and timedelta(0) <= race - s.date < RACE_WEEK
    ]


def _edited_touched(window: ProposalWindow) -> list[RuleViolation]:
    return edited_touch_violations(
        window.sessions, window.changed_event_ids, window.user_requested_event_ids
    )


def edited_touch_violations(
    sessions: Iterable[ProposedSession], changed: frozenset[str], requested: frozenset[str]
) -> list[RuleViolation]:
    """Sessions the athlete edited that the change set touches without being asked to.

    Public so a caller can also run it over the rows a change *removed*:
    those are no longer in the resulting week, yet touching them is exactly
    what the athlete should be warned about.
    """
    touched = changed - requested
    return [
        RuleViolation(
            "edited_session_touched",
            f"{s.date.isoformat()} 的课被运动员手动改过，未经明确要求不应覆盖",
            s.date,
            s.event_id,
            "warning",
        )
        for s in sessions
        if s.athlete_edited and s.event_id is not None and s.event_id in touched
    ]
