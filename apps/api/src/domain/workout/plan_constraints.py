"""The constraints the weekly generator arranges around.

Shared with the proposal validator (``proposal_rules``) so that a plan the
generator would never produce is also a plan the validator never accepts.
Every value here is pinned by ``tests/domain/test_plan_constraints.py``.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Final

from domain.workout.prescription import INTERVALS, LONG, TEMPO

# A day next to one of these cannot host another one: hard days never touch.
HARD_WORKOUTS: Final[frozenset[str]] = frozenset({LONG, TEMPO, INTERVALS})

# Weekly distance progression: 2.5% per non-recovery week, never above 1.2x
# the phase target, with every progression cycle closing on a 0.7x week.
PROGRESSION_STEP: Final[float] = 0.025
PROGRESSION_CAP: Final[float] = 1.2
RECOVERY_WEEK_FACTOR: Final[float] = 0.7

# Easy and recovery days longer than this share of the daily average hand
# their surplus to the long run instead of becoming a second long session.
FLEXIBLE_DAY_CAP_RATIO: Final[float] = 0.8


def has_hard_neighbor(day: int, workout_types: Mapping[int, str]) -> bool:
    """Whether the day before or after ``day`` is a hard session."""
    return any(workout_types.get(neighbor) in HARD_WORKOUTS for neighbor in [day - 1, day + 1])
