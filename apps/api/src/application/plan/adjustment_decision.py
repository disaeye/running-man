"""The athlete's decision on one adjustment proposal: apply it, or keep the plan.

Both outcomes close the proposal and record what happened on the caller's
connection, in one transaction. Both accepting and declining are outbound
events on purpose: the agent learns which suggestions an athlete acts on or
declines (CIM class 2), and can retire any stale draft written for that session.
"""

from __future__ import annotations

import json
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.events.outbox import record_domain_event
from application.plan.plan_lock import bump_plan_version, lock_athlete_plan
from domain.generated.agent_events import DomainEvent
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.plan_adjustments import (
    APPLIED,
    PENDING,
    REVERTED,
    PlanAdjustmentRepo,
)


class AdjustmentNotApplicableError(Exception):
    """The proposal carries no adjusted prescription to write."""


class AdjustmentAlreadyDecidedError(Exception):
    """Another request closed the proposal between the lookup and the write."""


class AdjustmentTargetMissingError(Exception):
    """The session the proposal was written for no longer exists; applying it would be a lie."""


async def pending_adjustment(
    repo: PlanAdjustmentRepo, athlete_id: UUID, adjustment_id: UUID
) -> dict[str, object] | None:
    """读取指定运动员尚未决定的建议。"""
    rows = await repo.list_for_athlete(athlete_id, PENDING)
    for row in rows:
        if str(row.get("adjustment_id")) == str(adjustment_id):
            return row
    return None


def encode_prescription(value: dict[str, object]) -> str:
    """将处方编码为 JSON 文本。"""
    return json.dumps(value, ensure_ascii=True)


async def decide_adjustment(
    athlete_id: UUID, adjustment_id: UUID, decision: str
) -> dict[str, object] | None:
    """Close a pending proposal with the athlete's decision.

    ``APPLIED`` closes the proposal, rewrites the session, and notifies the agent;
    ``REVERTED`` closes the proposal and tells the agent it was declined.
    Returns ``None`` when no pending proposal with that id exists; raises before
    writing anything when the proposal cannot be applied or was decided concurrently.
    """
    if decision not in {APPLIED, REVERTED}:
        raise ValueError(f"unexpected decision: {decision}")
    await open_pool()
    repo = PlanAdjustmentRepo()
    pending = await pending_adjustment(repo, athlete_id, adjustment_id)
    if pending is None:
        return None
    adjusted = pending.get("adjusted_prescription")
    if decision == APPLIED and not isinstance(adjusted, dict):
        raise AdjustmentNotApplicableError(str(adjustment_id))
    event_id = str(pending["event_id"])
    async with get_pool().connection() as conn:
        await lock_athlete_plan(conn, athlete_id)
        decided = await repo.decide(athlete_id, adjustment_id, decision, conn=conn)
        if decided is None:
            raise AdjustmentAlreadyDecidedError(str(adjustment_id))
        if decision == APPLIED:
            assert isinstance(adjusted, dict)
            rewritten = await repo.apply_prescription(
                athlete_id, event_id, encode_prescription(adjusted), conn=conn
            )
            if rewritten == 0:
                # Rolls the decision above back with everything else.
                raise AdjustmentTargetMissingError(event_id)
            _ = await bump_plan_version(conn, athlete_id)
            event = DomainEvent.PLAN_ADJUSTMENT_APPLIED
        else:
            event = DomainEvent.PLAN_ADJUSTMENT_REJECTED
        await _record_decision(conn, athlete_id, event, str(decided["adjustment_id"]), event_id)
    return decided


async def _record_decision(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    event: DomainEvent,
    adjustment_id: str,
    event_id: str,
) -> None:
    await record_domain_event(
        conn,
        athlete_id,
        event,
        {"adjustment_id": adjustment_id, "event_id": event_id},
    )
