"""What a change to the raw data invalidates.

The raw tables (activities, streams, wellness, thresholds) are the athlete's
record. The derived tables (load facts, PMC, physiology, session
classifications, goal progress) are computed from them, and every computed
number is only as fresh as the last change to its inputs.

A change therefore names the scopes it invalidates. The scopes are the
vocabulary of that invalidation: they say *what* has to be recomputed, not
*how*.

Three rules the vocabulary follows:

* a scope is a property of the derived numbers, not of the table that
  changed. Changing an activity's RPE does not touch the load facts, but it
  does touch the session classification, because the classification reads the
  perceived exertion.
* a scope covers a range of the athlete's local days where the change can
  reach. A change with no day range (``None``) means "everything".
* the vocabulary is closed. Adding a scope means adding it here, so the
  places that have to react to it can be found.
"""

from __future__ import annotations

from typing import Final, Literal

DerivedScope = Literal[
    # The load facts of an activity: TSS, intensity factor, graded pace.
    "activity_load",
    # The estimated thresholds: HRmax, LTHR, threshold pace.
    "physiology",
    # The five-object session classification of an activity.
    "classification",
    # The progress of a goal, and the automatic verification of milestones.
    "goal_progress",
    # The proposed load adjustment of a planned session.
    "plan_adjustment",
]

ALL_SCOPES: Final = frozenset[DerivedScope](
    {
        "activity_load",
        "physiology",
        "classification",
        "goal_progress",
        "plan_adjustment",
    }
)

# A change to an activity's raw rows invalidates the numbers computed from
# that activity and the day totals built on it.
ACTIVITY_CHANGE_SCOPES: Final = frozenset[DerivedScope](
    {"activity_load", "physiology", "classification", "goal_progress", "plan_adjustment"}
)

# A change to the athlete's health rows invalidates the numbers that read
# them: the recovery signals, the goal progress and the proposed adjustments.
HEALTH_CHANGE_SCOPES: Final = frozenset[DerivedScope](
    {"physiology", "goal_progress", "plan_adjustment"}
)

# A change to the thresholds invalidates every load number computed against
# them, and the classifications that compare an activity to a threshold.
THRESHOLD_CHANGE_SCOPES: Final = frozenset[DerivedScope](
    {"activity_load", "physiology", "classification"}
)

# A change to what the athlete reported about an activity invalidates the
# classifications built on that report, but not the load facts.
REPORTED_CHANGE_SCOPES: Final = frozenset[DerivedScope]({"classification"})

# Race flags also feed race-goal matching and plan inputs.
RACE_FLAG_CHANGE_SCOPES: Final = frozenset[DerivedScope](
    {"classification", "goal_progress", "plan_adjustment"}
)
