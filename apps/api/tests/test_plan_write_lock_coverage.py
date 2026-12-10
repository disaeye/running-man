"""Static coverage gate guaranteeing all plan/rule-input writers use the shared athlete lock."""

from __future__ import annotations

from pathlib import Path

import pytest

pytestmark = pytest.mark.no_db

API_SRC = Path(__file__).resolve().parents[1] / "src"

WRITER_LOCK_REQUIREMENTS: dict[str, tuple[str, ...]] = {
    "application/plan/draft_commit.py": ("lock_athlete_plan",),
    "application/plan/draft_resolution.py": ("lock_athlete_plan", "lock_draft_resolution"),
    "application/plan/generator_service.py": ("lock_athlete_plan",),
    "application/calendar/manual_changes.py": ("lock_athlete_plan",),
    "application/plan/adjustment_decision.py": ("lock_athlete_plan",),
    "application/run_classification/link.py": ("lock_athlete_plan",),
    "application/athletes/profile_changes.py": ("lock_athlete_plan",),
    "application/computation/invalidation.py": ("lock_athlete_plan",),
    "application/athletes/changes.py": ("write_and_invalidate",),
    "application/activities/changes.py": ("write_and_invalidate",),
    "infrastructure/repositories/goals.py": ("lock_athlete_plan",),
    "infrastructure/repositories/goal_race_results.py": ("lock_athlete_plan",),
    "infrastructure/repositories/goal_termination.py": ("lock_athlete_plan",),
    "infrastructure/webhooks/repo.py": ("lock_athlete_plan",),
    "infrastructure/integrations/intervals/wellness_sync.py": ("lock_athlete_plan_sync",),
}


def test_every_plan_and_rule_input_writer_acquires_athlete_plan_lock() -> None:
    missing: list[str] = []
    for rel_path, tokens in WRITER_LOCK_REQUIREMENTS.items():
        target = API_SRC / rel_path
        if not target.exists():
            missing.append(f"{rel_path}: file missing")
            continue
        source = target.read_text(encoding="utf-8")
        for token in tokens:
            if token not in source:
                missing.append(f"{rel_path}: missing {token}")
    assert not missing, f"Plan write lock coverage gaps: {missing}"
