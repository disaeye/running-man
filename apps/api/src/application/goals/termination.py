"""Terminating a goal, and what it means for the plan it owns.

Two different user intents exist and the product must not conflate them:

* **abandon** — the goal stops being effective, but it stays in the goal
  list with its progress and milestones, so the athlete can look back at it.
* **remove** — the same termination, plus the goal leaves the list. Its
  history (completed sessions, real activities, plan revision snapshots)
  stays.

Both are one atomic operation: the goal stops being effective, its
not-yet-executed current and future sessions leave the plan, and its pending
load-adjustment proposals are closed. Everything that already happened stays.

Past sessions are history, not plan: a session scheduled yesterday and missed
belongs to the record of what was attempted, so it is not withdrawn. A session
scheduled earlier today still has not happened, so it leaves with the goal.
"""

from __future__ import annotations

from uuid import UUID

from infrastructure.repositories.goal_termination import (
    GoalTerminationRepo,
    GoalTerminationResult,
    TerminationMode,
)

__all__ = [
    "GoalTerminationOutcome",
    "GoalTerminationRepo",
    "GoalTerminationResult",
    "TerminationMode",
    "abandon_goal",
    "reactivate_goal",
    "remove_goal",
    "terminate_goal",
]


class GoalTerminationOutcome:
    """What terminating a goal changed, for the router and the client."""

    def __init__(self, result: GoalTerminationResult) -> None:
        self.found = result.found
        self.withdrawn_sessions = result.withdrawn_sessions
        self.cancelled_adjustments = result.cancelled_adjustments


async def terminate_goal(
    athlete_id: UUID, goal_id: UUID, mode: TerminationMode
) -> GoalTerminationOutcome:
    """Terminate one goal and the plan it owns, in a single transaction."""
    result = await GoalTerminationRepo().terminate(athlete_id, goal_id, mode)
    return GoalTerminationOutcome(result)


async def abandon_goal(athlete_id: UUID, goal_id: UUID) -> GoalTerminationOutcome:
    """Stop the goal from being effective; it stays visible with its history."""
    return await terminate_goal(athlete_id, goal_id, "abandon")


async def remove_goal(athlete_id: UUID, goal_id: UUID) -> GoalTerminationOutcome:
    """Stop the goal and take it out of the list; its history stays."""
    return await terminate_goal(athlete_id, goal_id, "remove")


async def reactivate_goal(athlete_id: UUID, goal_id: UUID) -> bool:
    """Make an abandoned goal effective again.

    The plan is not restored: its unexecuted sessions were withdrawn when the
    goal was terminated. The athlete regenerates the plan from the goal page.
    """
    return await GoalTerminationRepo().reactivate(athlete_id, goal_id)
