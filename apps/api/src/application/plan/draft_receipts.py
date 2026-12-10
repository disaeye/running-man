"""Serialize the result of an authoritative commit, including replayed warnings."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from datetime import date
from typing import Literal, cast

from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    PlanChange,
    ReplaceChange,
    RescheduleChange,
)
from application.plan.draft_errors import DraftReceiptUnavailableError
from domain.workout.proposal_types import RuleViolation


def freeze_changes(changes: Sequence[PlanChange]) -> tuple[PlanChange, ...]:
    """Detach mutable JSON from caller-owned objects before the first await."""
    frozen: list[PlanChange] = []
    for change in changes:
        if isinstance(change, ReplaceChange):
            payload = json.loads(json.dumps(change.prescription, allow_nan=False))
            frozen.append(ReplaceChange(change.event_id, payload))
        elif isinstance(change, AddChange):
            payload = json.loads(json.dumps(change.prescription, allow_nan=False))
            frozen.append(AddChange(
                change.event_id, change.start_time, change.name, change.sport_type,
                change.training_type, payload,
            ))
        else:
            frozen.append(change)
    return tuple(frozen)


def change_payload(change: PlanChange) -> dict[str, object]:
    """Record the exact change, not a complete historical plan snapshot."""
    match change:
        case ReplaceChange():
            return {
                "op": "replace", "event_id": change.event_id, "prescription": change.prescription,
            }
        case RescheduleChange():
            return {
                "op": "reschedule", "event_id": change.event_id,
                "start_time": change.start_time.isoformat(),
            }
        case CancelChange():
            return {"op": "cancel", "event_id": change.event_id}
        case AddChange():
            return {
                "op": "add", "event_id": change.event_id,
                "start_time": change.start_time.isoformat(),
                "name": change.name, "sport_type": change.sport_type,
                "training_type": change.training_type, "prescription": change.prescription,
            }


def content_digest(payload: dict[str, object]) -> str:
    """Hash the approved content deterministically; not an authorization token."""
    encoded = json.dumps(
        payload, sort_keys=True, ensure_ascii=True, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def notes_from_receipt(value: object) -> list[str]:
    if not isinstance(value, dict) or not isinstance(value.get("notes"), list):
        raise DraftReceiptUnavailableError("草稿回执缺少校验说明，请人工核对")
    notes = value["notes"]
    if any(not isinstance(note, str) for note in notes):
        raise ValueError("草稿回执的 notes 无效")
    return list(notes)


def warnings_from_receipt(value: object) -> list[RuleViolation]:
    if value is None:
        raise DraftReceiptUnavailableError("旧草稿缺少完整回执，请人工核对原始版本")
    if not isinstance(value, dict):
        raise ValueError("草稿回执无效")
    raw = value.get("warnings")
    if not isinstance(raw, list):
        raise ValueError("草稿回执的 warnings 无效")
    result: list[RuleViolation] = []
    for item in raw:
        if not isinstance(item, dict):
            raise ValueError("草稿回执的 warning 无效")
        day = item.get("date")
        severity = item.get("severity")
        if severity not in {"error", "warning"}:
            raise ValueError("草稿回执的 severity 无效")
        result.append(RuleViolation(
            code=str(item["code"]),
            message=str(item["message"]),
            date=date.fromisoformat(day) if isinstance(day, str) else None,
            event_id=str(item["event_id"]) if item.get("event_id") is not None else None,
            severity=cast(Literal["error", "warning"], severity),
        ))
    return result
