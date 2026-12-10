"""Draft candidates must be complete and safe before preview or write."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

import pytest

from application.plan.draft_changes import AddChange, ReplaceChange, validate_plan_changes
from domain.workout.proposal_types import ProposedSession

START = datetime(2026, 6, 10, 6, tzinfo=UTC)
VALID: dict[str, object] = {"type": "easy", "duration_min": 50, "predicted_distance_m": 8000}


def _replacement(**updates: Any) -> ReplaceChange:
    return ReplaceChange("session", VALID | updates)


def test_complete_candidate_is_accepted() -> None:
    validate_plan_changes([_replacement(), AddChange("new", START, "run", "run", "easy", VALID)])


@pytest.mark.parametrize("field", ["type", "duration_min", "predicted_distance_m"])
def test_missing_required_field_is_rejected(field: str) -> None:
    payload = {key: value for key, value in VALID.items() if key != field}
    with pytest.raises(ValueError, match=field):
        validate_plan_changes([ReplaceChange("session", payload)])


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("duration_min", None), ("duration_min", -10), ("duration_min", 1.5),
        ("predicted_distance_m", None), ("predicted_distance_m", -1),
        ("predicted_distance_m", float("nan")), ("predicted_distance_m", float("inf")),
        ("predicted_tss", -1), ("predicted_tss", True), ("type", "unknown"),
        ("segments", "not a list"), ("segments", ["not an object"]),
    ],
)
def test_invalid_required_or_optional_values_are_rejected(field: str, value: object) -> None:
    with pytest.raises(ValueError, match=field):
        validate_plan_changes([_replacement(**{field: value})])


def test_conflicting_add_type_and_duplicate_targets_are_rejected() -> None:
    with pytest.raises(ValueError, match="training_type"):
        validate_plan_changes([AddChange("new", START, "run", "run", "tempo", VALID)])
    with pytest.raises(ValueError, match="session"):
        validate_plan_changes([_replacement(), _replacement()])


def test_nonfinite_values_inside_segments_are_rejected() -> None:
    with pytest.raises(ValueError, match="segments"):
        validate_plan_changes([_replacement(segments=[{"duration_min": float("nan")}])])


def test_fractional_distance_is_not_truncated_before_rules() -> None:
    session = ProposedSession.from_row({"date": date(2026, 6, 10), "training_type": "easy", "distance_m": 12000.9})
    assert session.distance_m == 12000.9
