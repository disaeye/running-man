"""Commit a draft the athlete approved: once, on a matching baseline, only if valid."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import asdict, dataclass, field
from datetime import date
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.events.outbox import record_domain_event
from application.plan import draft_receipts
from application.plan.draft_baseline import (
    BaselineRow,
    assert_baseline,
    superseded_event_ids,
)
from application.plan.draft_changes import PlanChange, apply_changes, validate_plan_changes
from application.plan.draft_errors import DraftConflictError, DraftStaleError
from application.plan.plan_lock import bump_plan_version, lock_athlete_plan, read_plan_version
from application.plan.proposal_validation import validate_changes, violation_payload
from domain.generated.agent_events import DomainEvent
from domain.workout.proposal_rules import RuleViolation
from infrastructure.repositories.plan_adjustments import PlanAdjustmentRepo
from infrastructure.repositories.plan_revisions import PlanRevisionRepo

REASON_PREFIX = "agent_draft:"


@dataclass(frozen=True)
class CommitReceipt:
    revision_id: UUID
    created: bool
    warnings: list[RuleViolation]
    notes: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class DraftCommitOptions:
    target_day: date | None = None
    user_requested_event_ids: frozenset[str] = frozenset()
    expected_plan_version: int | None = None
    require_evidence_for_load_increase: bool = False
    commit: bool = True


async def commit_plan_draft(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    draft_id: UUID,
    changes: Sequence[PlanChange],
    baseline: Sequence[BaselineRow],
    *,
    target_day: date | None = None,
    user_requested_event_ids: frozenset[str] = frozenset(),
) -> CommitReceipt:
    """Apply approved changes atomically under the shared athlete plan lock."""
    opts = DraftCommitOptions(
        target_day=target_day, user_requested_event_ids=user_requested_event_ids
    )
    return await commit_versioned_plan_draft(
        conn, athlete_id, goal_id, draft_id, changes, baseline, opts
    )


async def commit_versioned_plan_draft(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    draft_id: UUID,
    changes: Sequence[PlanChange],
    baseline: Sequence[BaselineRow],
    options: DraftCommitOptions,
) -> CommitReceipt:
    """Apply approved changes with version fencing and savepoint support."""
    validate_plan_changes(changes)
    changes = draft_receipts.freeze_changes(changes)
    events = [draft_receipts.change_payload(change) for change in changes]
    baseline = tuple(baseline)
    snapshot = sorted((asdict(row) for row in baseline), key=lambda row: str(row["event_id"]))
    await lock_athlete_plan(conn, athlete_id)
    digest = draft_receipts.content_digest({
        "goal_id": str(goal_id),
        "changes": events,
        "baseline": json.loads(json.dumps(snapshot, default=str)),
        "target_day": options.target_day.isoformat() if options.target_day else None,
        "user_requested_event_ids": sorted(options.user_requested_event_ids),
    })
    revision_id = await PlanRevisionRepo().insert_if_new(
        athlete_id, goal_id, f"{REASON_PREFIX}{draft_id}", events, [], draft_id, conn
    )
    if revision_id is None:
        return await _existing_receipt(conn, athlete_id, draft_id, digest)
    if options.expected_plan_version is not None:
        cur_ver = await read_plan_version(conn, athlete_id)
        if cur_ver != options.expected_plan_version:
            raise DraftStaleError(
                f"课表版本已更新（预期 {options.expected_plan_version}，当前 {cur_ver}）"
            )
    before_rows = await assert_baseline(conn, athlete_id, changes, baseline)
    verdict = await validate_changes(
        conn,
        athlete_id,
        goal_id,
        changes,
        target_day=options.target_day,
        user_requested_event_ids=options.user_requested_event_ids,
        require_evidence_for_load_increase=options.require_evidence_for_load_increase,
    )
    if not verdict.ok:
        raise DraftConflictError(verdict.violations)
    warnings = [v for v in verdict.violations if v.severity == "warning"]
    await PlanRevisionRepo().record_agent_receipt(
        conn,
        revision_id,
        {
            "content_digest": digest,
            "notes": verdict.notes,
            "warnings": [violation_payload(v) for v in warnings],
        },
        before_rows,
    )
    await _apply_and_close(
        conn, athlete_id, goal_id, changes, draft_id, revision_id, commit=options.commit
    )
    return CommitReceipt(revision_id, created=True, warnings=warnings, notes=verdict.notes)


async def _existing_receipt(
    conn: AsyncConnection[DictRow], athlete_id: UUID, draft_id: UUID, digest: str
) -> CommitReceipt:
    existing = await PlanRevisionRepo().find_by_agent_draft(athlete_id, draft_id, conn)
    if existing is None:
        raise DraftStaleError("这份草稿正在被另一个确认处理，请稍后重试")
    receipt = existing["agent_receipt"]
    warnings = draft_receipts.warnings_from_receipt(receipt)
    if not isinstance(receipt, dict) or receipt.get("content_digest") != digest:
        raise DraftStaleError("草稿 ID 已绑定其他确认内容，请重新预览")
    notes = draft_receipts.notes_from_receipt(receipt)
    return CommitReceipt(UUID(str(existing["revision_id"])), False, warnings, notes)


async def _apply_and_close(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    changes: Sequence[PlanChange],
    draft_id: UUID,
    revision_id: UUID,
    *,
    commit: bool = True,
) -> None:
    outcomes = await apply_changes(conn, athlete_id, goal_id, list(changes), revision_id)
    unapplied = [outcome.event_id for outcome in outcomes if not outcome.applied]
    if unapplied:
        raise DraftStaleError(f"课表事件在提交时已不可修改：{', '.join(unapplied)}")
    await PlanAdjustmentRepo().supersede_for_events(
        conn, athlete_id, superseded_event_ids(changes), draft_id
    )
    await record_domain_event(
        conn,
        athlete_id,
        DomainEvent.PLAN_COMMITTED,
        {"draft_id": str(draft_id), "revision_id": str(revision_id)},
    )
    _ = await bump_plan_version(conn, athlete_id)
    if commit:
        await conn.commit()


__all__ = [
    "REASON_PREFIX",
    "BaselineRow",
    "CommitReceipt",
    "DraftCommitOptions",
    "commit_plan_draft",
    "commit_versioned_plan_draft",
]
