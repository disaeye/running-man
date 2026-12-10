"""Deterministic R1 plan materializer: turns model intents into versioned prescriptions."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import asdict
from datetime import date, datetime, time
from typing import Final, cast
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    PlanChange,
    ReplaceChange,
    RescheduleChange,
    validate_plan_changes,
)
from application.plan.draft_commit import BaselineRow
from application.plan.draft_errors import DraftMissingError
from application.plan.draft_receipts import change_payload
from application.plan.plan_context_io import load_goal
from application.plan.plan_inputs import athlete_settings
from application.plan.plan_lock import read_plan_version
from application.plan.prescription_builder import build_prescription, resolve_pace_step
from application.plan.proposal_validation import validate_changes, violation_payload
from application.plan.proposal_window import SessionRow, load_target_rows
from domain.time import resolve_zone
from domain.workout.prescription import description

ALLOWED_EDIT_TYPES: Final = frozenset({"easy", "recovery", "long", "tempo", "intervals"})


def _parse_start_time(raw: Mapping[str, object], tz: ZoneInfo) -> datetime:
    day_val = raw.get("day")
    if isinstance(day_val, str) and day_val.strip():
        return datetime.combine(date.fromisoformat(day_val.strip()), time(hour=6), tzinfo=tz)
    iso = raw.get("start_time")
    if isinstance(iso, str) and iso.strip():
        dt = datetime.fromisoformat(iso.strip())
        return dt.replace(tzinfo=tz) if dt.tzinfo is None else dt.astimezone(tz)
    raise ValueError("必须提供有效的日期 (day: YYYY-MM-DD) 或带时区的时间 (start_time)")


def _require_duration(raw: Mapping[str, object]) -> int:
    val = raw.get("duration_min")
    if isinstance(val, bool) or not isinstance(val, int) or val <= 0:
        raise ValueError("duration_min 必须是正整数")
    return val


def _require_type(raw: Mapping[str, object]) -> str:
    t = str(raw.get("training_type") or "").strip().lower()
    if t not in ALLOWED_EDIT_TYPES:
        raise ValueError(f"training_type 必须是 {sorted(ALLOWED_EDIT_TYPES)} 之一")
    return t


async def _materialize_one(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    goal: dict[str, object],
    tz: ZoneInfo,
    intent: Mapping[str, object],
) -> PlanChange:
    op = str(intent.get("op") or "").strip().lower()
    if op == "cancel":
        return CancelChange(event_id=str(intent["event_id"]).strip())
    if op == "reschedule":
        start_time = _parse_start_time(intent, tz)
        return RescheduleChange(event_id=str(intent["event_id"]).strip(), start_time=start_time)
    if op == "replace":
        event_id = str(intent["event_id"]).strip()
        row_map = await load_target_rows(conn, athlete_id, [CancelChange(event_id)], tz)
        target_day = row_map[event_id].date
        ttype, dur = _require_type(intent), _require_duration(intent)
        step = await resolve_pace_step(conn, athlete_id, goal, target_day)
        prescription, _tss = build_prescription(ttype, dur, step)
        return ReplaceChange(event_id=event_id, prescription=prescription)
    if op == "add":
        start_time = _parse_start_time(intent, tz)
        ttype, dur = _require_type(intent), _require_duration(intent)
        sport = str(intent.get("sport_type") or "run").strip().lower() or "run"
        raw_eid = str(intent.get("event_id") or "").strip()
        event_id = raw_eid or f"agent:{goal_id}:{uuid4().hex[:12]}"
        step = await resolve_pace_step(conn, athlete_id, goal, start_time.astimezone(tz).date())
        prescription, _tss = build_prescription(ttype, dur, step)
        name = f"{description(ttype, sport)}（{dur} 分钟）"
        return AddChange(event_id, start_time, name, sport, ttype, prescription)
    raise ValueError(f"未知操作类型 op={op!r}；仅支持 replace / reschedule / cancel / add")


def build_diff_summary(
    changes: Sequence[PlanChange], targets: Mapping[str, SessionRow], tz: ZoneInfo
) -> list[str]:
    """Generate human-readable diff lines from deterministic materialized fields."""
    lines: list[str] = []
    for ch in changes:
        if isinstance(ch, CancelChange):
            prior = targets.get(ch.event_id)
            label = f"{prior.date.isoformat()} {prior.training_type}" if prior else ch.event_id
            lines.append(f"取消 {label}")
        elif isinstance(ch, RescheduleChange):
            prior = targets.get(ch.event_id)
            day_str = ch.start_time.astimezone(tz).date().isoformat()
            label = f"{prior.date.isoformat()} {prior.training_type}" if prior else ch.event_id
            lines.append(f"改期 {label} → {day_str}")
        elif isinstance(ch, ReplaceChange):
            prior = targets.get(ch.event_id)
            km = float(cast(float | int, ch.prescription["predicted_distance_m"])) / 1000.0
            day_label = prior.date.isoformat() if prior else ch.event_id
            ptype, dur = ch.prescription["type"], ch.prescription["duration_min"]
            lines.append(f"替换 {day_label} → {ptype} {dur} 分钟 ({km:.1f} km)")
        else:
            km = float(cast(float | int, ch.prescription["predicted_distance_m"])) / 1000.0
            day_str = ch.start_time.astimezone(tz).date().isoformat()
            dur = ch.prescription["duration_min"]
            lines.append(f"新增 {day_str} {ch.training_type} {dur} 分钟 ({km:.1f} km)")
    return lines


def _serialize_baseline(rows: Sequence[BaselineRow]) -> list[dict[str, object]]:
    items: list[dict[str, object]] = []
    for row in rows:
        raw = asdict(row)
        raw["revision_id"] = str(row.revision_id) if row.revision_id is not None else None
        raw["start_time"] = row.start_time.isoformat()
        items.append(raw)
    return items


async def materialize_and_validate_proposal(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    raw_intents: Sequence[Mapping[str, object]],
    *,
    target_day: date | None = None,
    user_requested_event_ids: frozenset[str] = frozenset(),
) -> dict[str, object]:
    """Deterministically materialize intents, capture baseline/version, and validate."""
    if not raw_intents:
        raise ValueError("changes 不能为空")
    settings = await athlete_settings(athlete_id, conn)
    tz = resolve_zone(settings.timezone)
    try:
        goal = await load_goal(athlete_id, goal_id, conn)
    except ValueError as err:
        raise DraftMissingError(str(err)) from err

    plan_version = await read_plan_version(conn, athlete_id)
    changes = [
        await _materialize_one(conn, athlete_id, goal_id, goal, tz, item) for item in raw_intents
    ]
    validate_plan_changes(changes)
    touched_ids = [
        ch.event_id
        for ch in changes
        if isinstance(ch, ReplaceChange | RescheduleChange | CancelChange)
    ]
    baseline = await BaselineRow.capture(conn, athlete_id, touched_ids)
    targets = await load_target_rows(conn, athlete_id, changes, tz)
    verdict = await validate_changes(
        conn,
        athlete_id,
        goal_id,
        changes,
        target_day=target_day,
        user_requested_event_ids=user_requested_event_ids,
        require_evidence_for_load_increase=True,
    )
    warnings = [violation_payload(v) for v in verdict.violations if v.severity == "warning"]
    errors = [violation_payload(v) for v in verdict.violations if v.severity == "error"]
    return {
        "ok": verdict.ok,
        "goal_id": str(goal_id),
        "plan_version": plan_version,
        "changes": [change_payload(ch) for ch in changes],
        "baseline": _serialize_baseline(baseline),
        "affected_event_ids": sorted({ch.event_id for ch in changes}),
        "diff_summary": build_diff_summary(changes, targets, tz),
        "violations": errors + warnings,
        "warnings": warnings,
        "notes": list(verdict.notes),
    }
