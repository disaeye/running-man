"""Frozen byte payload decoding & receipt types for authoritative HITL resolutions."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal, cast
from uuid import UUID

from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    PlanChange,
    ReplaceChange,
    RescheduleChange,
)
from application.plan.draft_commit import BaselineRow

ResolutionStatus = Literal["applied", "not_applied"]


@dataclass(frozen=True)
class DraftResolutionRequest:
    athlete_id: UUID
    draft_id: UUID
    resolution_id: UUID
    payload_sha256: str
    payload_bytes: str
    commit_deadline: datetime
    goal_id_hint: UUID | None = None
    target_day: object = None


@dataclass(frozen=True)
class DraftResolutionReceipt:
    resolution_id: UUID
    draft_id: UUID
    status: ResolutionStatus
    created: bool
    reason_code: str | None = None
    revision_id: UUID | None = None
    warnings: list[dict[str, object]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    violations: list[dict[str, object]] = field(default_factory=list)
    message: str | None = None

    def to_payload(self) -> dict[str, object]:
        return {
            "found": True,
            "resolution_id": str(self.resolution_id),
            "draft_id": str(self.draft_id),
            "status": self.status,
            "created": self.created,
            "reason_code": self.reason_code,
            "revision_id": str(self.revision_id) if self.revision_id else None,
            "warnings": self.warnings,
            "notes": self.notes,
            "violations": self.violations,
            "message": self.message,
        }


def _parse_change(raw: Mapping[str, object]) -> PlanChange:
    op = str(raw["op"])
    event_id = str(raw["event_id"])
    if op == "replace":
        return ReplaceChange(event_id, dict(cast(Mapping[str, object], raw["prescription"])))
    if op == "reschedule":
        return RescheduleChange(event_id, datetime.fromisoformat(str(raw["start_time"])))
    if op == "cancel":
        return CancelChange(event_id)
    if op == "add":
        return AddChange(
            event_id,
            datetime.fromisoformat(str(raw["start_time"])),
            str(raw["name"]),
            str(raw["sport_type"]),
            str(raw["training_type"]),
            dict(cast(Mapping[str, object], raw["prescription"])),
        )
    raise ValueError(f"unsupported change op: {op}")


def _parse_baseline(raw_list: object) -> list[BaselineRow]:
    if not isinstance(raw_list, list):
        raise ValueError("baseline must be a list")
    rows: list[BaselineRow] = []
    for item in raw_list:
        if not isinstance(item, Mapping):
            raise ValueError("baseline item must be an object")
        rev = item.get("revision_id")
        rows.append(
            BaselineRow(
                event_id=str(item["event_id"]),
                revision_id=UUID(str(rev)) if rev is not None else None,
                status=str(item["status"]),
                done=bool(item["done"]),
                athlete_edited=bool(item["athlete_edited"]),
                start_time=datetime.fromisoformat(str(item["start_time"])),
                content_digest=str(item.get("content_digest") or ""),
            )
        )
    return rows


def decode_frozen_payload(
    athlete_id: UUID,
    draft_id: UUID,
    payload_sha256: str,
    payload_bytes: str,
) -> tuple[UUID, list[PlanChange], list[BaselineRow], int | None, frozenset[str], datetime]:
    """Verify exact SHA-256 of frozen bytes before JSON parsing (06c §3)."""
    actual_sha = hashlib.sha256(payload_bytes.encode("utf-8")).hexdigest()
    if actual_sha != payload_sha256:
        raise ValueError("HASH_MISMATCH:草案内容校验哈希不匹配")
    parsed = json.loads(payload_bytes)
    if not isinstance(parsed, dict):
        raise ValueError("INVALID_PAYLOAD:草案载荷格式错误")
    if parsed.get("user_id") != str(athlete_id) or parsed.get("draft_id") != str(draft_id):
        raise ValueError("INVALID_PAYLOAD:草案主体或编号不匹配")
    goal_id = UUID(str(parsed["goal_id"]))
    expires_at = datetime.fromisoformat(str(parsed["expires_at"]))
    changes = [_parse_change(item) for item in cast(list[Mapping[str, object]], parsed["changes"])]
    baseline = _parse_baseline(parsed.get("baseline", []))
    raw_ver = parsed.get("plan_version")
    plan_version = (
        int(raw_ver) if isinstance(raw_ver, int) and not isinstance(raw_ver, bool) else None
    )
    raw_req = parsed.get("user_requested_event_ids") or []
    user_req = frozenset(str(x) for x in raw_req if isinstance(x, str))
    return goal_id, changes, baseline, plan_version, user_req, expires_at


def receipt_from_row(row: Mapping[str, object], *, created: bool) -> DraftResolutionReceipt:
    """Rehydrate a stored ``plan_draft_resolutions`` row into a receipt object."""
    raw_receipt = row.get("receipt_json")
    receipt = dict(raw_receipt) if isinstance(raw_receipt, Mapping) else {}
    raw_warnings = receipt.get("warnings")
    raw_notes = receipt.get("notes")
    raw_violations = receipt.get("violations")
    raw_msg = receipt.get("message")
    rev = row.get("revision_id")
    return DraftResolutionReceipt(
        resolution_id=UUID(str(row["resolution_id"])),
        draft_id=UUID(str(row["draft_id"])),
        status=cast(ResolutionStatus, str(row["status"])),
        created=created,
        reason_code=str(row["reason_code"]) if row.get("reason_code") is not None else None,
        revision_id=UUID(str(rev)) if rev is not None else None,
        warnings=list(raw_warnings) if isinstance(raw_warnings, list) else [],
        notes=[str(n) for n in raw_notes] if isinstance(raw_notes, list) else [],
        violations=list(raw_violations) if isinstance(raw_violations, list) else [],
        message=str(raw_msg) if isinstance(raw_msg, str) else None,
    )
