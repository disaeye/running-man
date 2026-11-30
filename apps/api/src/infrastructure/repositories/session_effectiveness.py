"""Which planned sessions still belong to an effective plan.

One rule, stated once, so every plan read path answers it the same way.

**The plan of a goal ends with the goal.** A session belongs to a goal through
``plan_goal_id``. When that goal stops being effective — abandoned, removed
from the list, or closed by a race result — the sessions it planned that were
never executed leave the plan: they must no longer be recommended, reminded,
executed or counted as planned load.

Two things are explicitly *not* affected:

* completed sessions of an ended goal stay. They happened, and the training
  calendar, the weekly progress and the plan quality still report them.
* missed sessions of an ended goal that are already in the past stay as
  history. The plan existed then; what it planned for today never will.

Terminating a goal withdraws the same set in one transaction: the current and
future sessions that were never executed are marked ``cancelled`` with
``deleted_by='goal_terminated'``. The predicates below mirror that rule, so a
row that was withdrawn is out of the plan, and a row that predates the
withdrawal (an old data set, or a goal ended through another path) is judged
by the same rule instead of being trusted.

A goal is effective while it is active and neither terminated nor removed.
The ``terminated_at`` and ``deleted_at`` columns are the authoritative
record; the status is the athlete's own word for it.

Neither predicate deletes anything. The session row stays; what changes is
whether it may participate in a decision.

The predicates are written for a query that aliases ``training_calendar`` as
``session``. They are literal text so the queries that embed them stay
literal SQL for the driver, and they need no bound parameters: the athlete's
zone is read from the session's own row.
"""

from __future__ import annotations

from typing import Final

# A pending session may only be planned while its goal is still effective.
_EFFECTIVE_GOAL: Final = """
        EXISTS (
            SELECT 1 FROM goals g
            WHERE g.goal_id = session.plan_goal_id
              AND g.status = 'active'
              AND g.terminated_at IS NULL
              AND g.deleted_at IS NULL
        )
"""

# The athlete's own calendar day decides what is still to come. A session
# earlier today has not happened yet, so it still leaves with its goal; a
# session earlier this week is history and stays.
_STILL_TO_COME: Final = """
        (session.start_time AT TIME ZONE (
            SELECT timezone FROM athletes WHERE id = session.athlete_id
        ))::date >= (now() AT TIME ZONE (
            SELECT timezone FROM athletes WHERE id = session.athlete_id
        ))::date
"""

# A session is in the plan when it was not called off, and either it is not
# pending any more, or its goal is still effective, or it is already history.
IN_PLAN_PREDICATE: Final = f"""
    session.status <> 'cancelled'
    AND (
        session.status <> 'planned'
        OR session.done
        OR session.plan_goal_id IS NULL
        OR {_EFFECTIVE_GOAL}
        OR NOT {_STILL_TO_COME}
    )
"""

# The same rule, restricted to sessions that are still to be executed.
PENDING_IN_PLAN_PREDICATE: Final = f"""
    session.status = 'planned'
    AND session.done = false
    AND (
        session.plan_goal_id IS NULL
        OR {_EFFECTIVE_GOAL}
        OR NOT {_STILL_TO_COME}
    )
"""
