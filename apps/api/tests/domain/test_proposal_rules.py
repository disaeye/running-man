"""The deterministic review of a proposed change to one week of the calendar."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from domain.workout.proposal_rules import (
    ProposalFacts,
    ProposalWindow,
    RuleViolation,
    validate_proposal,
)

MONDAY = date(2026, 6, 8)  # a Monday


def _session(day: date, training_type: str, **overrides: Any) -> dict[str, Any]:
    session: dict[str, Any] = {
        "date": day,
        "training_type": training_type,
        "start_time": datetime.combine(day, time(6), tzinfo=UTC),
        "duration_min": 60,
        "distance_m": 10000.0,
    }
    session.update(overrides)
    return session


def _facts(**overrides: Any) -> dict[str, Any]:
    facts: dict[str, Any] = {
        "week_start": MONDAY,
        "baseline_weekly_distance_m": 40000.0,
        "max_intensity": "high",
        "readiness_days": frozenset(),
        "max_session_duration_min": 120,
        "rest_days": 2,
        "race_date": None,
    }
    facts.update(overrides)
    return facts


def _check(*rows: dict[str, Any], changed: frozenset[str] = frozenset(), **facts: Any) -> list[RuleViolation]:
    window = ProposalWindow.from_rows(MONDAY, rows, changed)
    return validate_proposal(window, ProposalFacts.from_mapping(_facts(**facts)))


def _codes(violations: list[RuleViolation]) -> list[str]:
    return [violation.code for violation in violations]


def test_a_clean_week_has_no_violations() -> None:
    assert (
        _check(
            _session(MONDAY + timedelta(days=1), "easy"),
            _session(MONDAY + timedelta(days=3), "tempo"),
            _session(MONDAY + timedelta(days=6), "long", distance_m=18000.0),
            baseline_weekly_distance_m=60000.0,
        )
        == []
    )


def test_weekly_volume_cap_uses_the_generator_progression_cap() -> None:
    row = _session(MONDAY + timedelta(days=2), "long", distance_m=49000.0)

    too_far = _check(row, baseline_weekly_distance_m=40000.0)
    assert _codes(too_far) == ["weekly_volume_jump"]
    assert too_far[0].severity == "error"

    at_cap = _check(row, baseline_weekly_distance_m=60000.0)  # 49 km is under 1.2 × 60 km
    assert at_cap == []


def test_volume_is_not_judged_without_a_baseline() -> None:
    assert _check(_session(MONDAY, "long", distance_m=90000.0), baseline_weekly_distance_m=None) == []


def test_hard_sessions_closer_than_48_hours_are_rejected() -> None:
    violations = _check(_session(MONDAY, "intervals"), _session(MONDAY + timedelta(days=1), "tempo"))

    assert _codes(violations) == ["hard_session_spacing"]
    assert violations[0].message.endswith("间隔 24 小时，少于 48 小时")


def test_hard_sessions_across_the_week_boundary_are_still_24_hours_apart() -> None:
    sunday = MONDAY - timedelta(days=1)
    violations = _check(_session(sunday, "intervals"), _session(MONDAY, "tempo"))

    assert _codes(violations) == ["hard_session_spacing"]


def test_hard_sessions_at_the_same_time_are_rejected() -> None:
    violations = _check(_session(MONDAY, "intervals"), _session(MONDAY, "tempo"))
    assert _codes(violations) == ["hard_session_spacing"]


def test_hard_sessions_two_days_apart_and_easy_neighbors_are_fine() -> None:
    assert (
        _check(
            _session(MONDAY, "intervals"),
            _session(MONDAY + timedelta(days=1), "easy"),
            _session(MONDAY + timedelta(days=2), "tempo"),
        )
        == []
    )


def test_readiness_caps_intensity_only_on_the_days_it_describes() -> None:
    violations = _check(
        _session(MONDAY, "intervals"),
        _session(MONDAY + timedelta(days=4), "tempo"),
        max_intensity="low",
        readiness_days=frozenset({MONDAY}),
    )

    assert _codes(violations) == ["readiness_cap"]
    assert violations[0].date == MONDAY


def test_rest_band_only_allows_recovery_as_a_warning() -> None:
    tuesday = MONDAY + timedelta(days=1)
    violations = _check(
        _session(MONDAY, "recovery"),
        _session(tuesday, "easy"),
        max_intensity="none",
        readiness_days=frozenset({MONDAY, tuesday}),
    )

    assert [(v.date, v.severity) for v in violations] == [(MONDAY, "warning"), (tuesday, "error")]


def test_session_duration_over_the_athlete_limit_is_an_error() -> None:
    violations = _check(_session(MONDAY, "long", duration_min=150))

    assert _codes(violations) == ["session_duration_cap"]


def test_too_few_rest_days_is_a_warning() -> None:
    rows = tuple(_session(MONDAY + timedelta(days=offset), "easy") for offset in range(7))

    violations = _check(*rows, baseline_weekly_distance_m=None)

    assert _codes(violations) == ["rest_day_floor"]
    assert violations[0].severity == "warning"


def test_hard_session_in_race_week_is_a_warning() -> None:
    violations = _check(_session(MONDAY + timedelta(days=2), "intervals"), race_date=MONDAY + timedelta(days=6))

    assert _codes(violations) == ["race_week_hard"]


def test_touching_an_athlete_edited_session_without_request_is_a_warning() -> None:
    edited = _session(MONDAY, "tempo", athlete_edited=True, event_id="evt-1")

    assert _codes(_check(edited, changed=frozenset({"evt-1"}))) == ["edited_session_touched"]

    window = ProposalWindow.from_rows(
        MONDAY, [edited], changed_event_ids=frozenset({"evt-1"}), user_requested_event_ids=frozenset({"evt-1"})
    )
    assert validate_proposal(window, ProposalFacts.from_mapping(_facts())) == []


def test_violations_are_sorted_by_code_then_date() -> None:
    tuesday = MONDAY + timedelta(days=1)
    violations = _check(
        _session(MONDAY, "intervals"),
        _session(tuesday, "tempo", duration_min=200),
        max_intensity="none",
        readiness_days=frozenset({MONDAY, tuesday}),
    )

    assert [(v.code, v.date) for v in violations] == [
        ("hard_session_spacing", None),
        ("readiness_cap", MONDAY),
        ("readiness_cap", tuesday),
        ("session_duration_cap", tuesday),
    ]


def test_rows_with_wrong_types_are_rejected() -> None:
    try:
        ProposalWindow.from_rows(MONDAY, [{"date": "2026-06-08", "training_type": "easy"}])
    except ValueError as error:
        assert "expected a date" in str(error)
    else:
        raise AssertionError("a text date must not be accepted")
