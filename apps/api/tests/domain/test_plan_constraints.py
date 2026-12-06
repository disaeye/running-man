"""The shared constraints behind both the generator and the proposal validator.

Pinning the values here means a coefficient cannot drift silently: the
generator arranges weeks with these numbers, and the validator that reviews
an agent's proposed changes judges them by the same ones.
"""

from domain.workout.plan_constraints import (
    FLEXIBLE_DAY_CAP_RATIO,
    HARD_WORKOUTS,
    PROGRESSION_CAP,
    PROGRESSION_STEP,
    RECOVERY_WEEK_FACTOR,
    has_hard_neighbor,
)


def test_generator_constants_are_pinned() -> None:
    assert HARD_WORKOUTS == frozenset({"long", "tempo", "intervals"})
    assert PROGRESSION_STEP == 0.025
    assert PROGRESSION_CAP == 1.2
    assert RECOVERY_WEEK_FACTOR == 0.7
    assert FLEXIBLE_DAY_CAP_RATIO == 0.8


def test_hard_neighbor_is_symmetric_and_ignores_easy_days() -> None:
    week = {0: "easy", 1: "intervals", 2: "recovery", 3: "easy", 4: "long"}

    assert has_hard_neighbor(0, week)
    assert has_hard_neighbor(2, week)
    assert has_hard_neighbor(3, week)
    assert not has_hard_neighbor(6, week)
    assert not has_hard_neighbor(1, week)  # the hard day itself has no hard neighbor
