"""Importer for hasaneyldrm/exercises-dataset JSON records with optional media sync."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import httpx

from application.strength.dataset_media import (
    DEFAULT_GITHUB_RAW_BASE,
    normalize_relative_media_path,
    sync_media_assets,
)
from domain.strength import (
    classify_exercise,
    translate_body_part_category,
    translate_equipment,
    translate_exercise_name_cn,
    translate_muscles,
)

DEFAULT_GITHUB_JSON_URL = f"{DEFAULT_GITHUB_RAW_BASE}/data/exercises.json"
ImportSource = Literal["local", "github"]


@dataclass(frozen=True, slots=True)
class DatasetImportRequest:
    source: ImportSource = "github"
    local_path: str | None = None
    include_media: bool = False
    remote_json_url: str = DEFAULT_GITHUB_JSON_URL


@dataclass(frozen=True, slots=True)
class NormalizedExerciseRow:
    external_id: str
    name_en: str
    name_cn: str
    category: str
    body_part: str | None
    target_muscle: str | None
    primary_muscles: list[str]
    secondary_muscles: list[str]
    equipment: str | None
    movement_pattern: str
    instructions: str | None
    instruction_steps: list[str] | None
    runner_tier: str
    runner_chain: str | None
    metric_mode: str
    is_unilateral: bool
    thumb_path: str | None
    gif_path: str | None
    media_attribution: str | None
    dataset_source: str = "exercises_dataset"


@dataclass(slots=True)
class DatasetImportProgress:
    state: Literal["idle", "running", "completed", "failed"] = "idle"
    source: str | None = None
    include_media: bool = False
    imported_count: int = 0
    media_synced_count: int = 0
    error: str | None = None


def _as_str_list(value: object) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(v).strip() for v in value if isinstance(v, str) and v.strip()]


def _extract_localized_instructions(raw: dict[str, object]) -> tuple[str | None, list[str] | None]:
    instr_obj = raw.get("instructions")
    steps_obj = raw.get("instruction_steps")
    text: str | None = None
    if isinstance(instr_obj, dict):
        zh_text = instr_obj.get("zh") or instr_obj.get("en")
        if isinstance(zh_text, str) and zh_text.strip():
            text = zh_text.strip()
    elif isinstance(instr_obj, str) and instr_obj.strip():
        text = instr_obj.strip()

    steps: list[str] | None = None
    if isinstance(steps_obj, dict):
        zh_steps = _as_str_list(steps_obj.get("zh")) or _as_str_list(steps_obj.get("en"))
        steps = zh_steps or None
    elif isinstance(steps_obj, list):
        parsed = _as_str_list(steps_obj)
        steps = parsed or None
    if text is None and steps:
        text = " ".join(steps[:3])
    return text, steps


def normalize_dataset_record(raw: dict[str, object]) -> NormalizedExerciseRow | None:
    raw_id = str(raw.get("id") or "").strip()
    name_en = " ".join(str(raw.get("name") or "").split())
    if not raw_id or not name_en:
        return None
    body_part = str(raw.get("body_part") or "").strip() or None
    target = str(raw.get("target") or "").strip() or None
    equipment_raw = str(raw.get("equipment") or "").strip() or None
    secondary_raw = _as_str_list(raw.get("secondary_muscles"))
    primary_raw = [target] if target else ([body_part] if body_part else ["core"])

    classified = classify_exercise(name_en, body_part, target, secondary_raw, equipment_raw)
    instructions, instruction_steps = _extract_localized_instructions(raw)
    thumb_path = normalize_relative_media_path(str(raw.get("image") or ""), "images")
    gif_path = normalize_relative_media_path(str(raw.get("gif_url") or ""), "videos")
    attribution = str(raw.get("attribution") or "").strip() or "© Gym visual"

    return NormalizedExerciseRow(
        external_id=f"exdb:{raw_id}",
        name_en=name_en,
        name_cn=translate_exercise_name_cn(name_en),
        category=translate_body_part_category(body_part),
        body_part=body_part,
        target_muscle=target,
        primary_muscles=translate_muscles(primary_raw) or primary_raw,
        secondary_muscles=translate_muscles(secondary_raw),
        equipment=translate_equipment(equipment_raw),
        movement_pattern=classified.movement_pattern,
        instructions=instructions,
        instruction_steps=instruction_steps,
        runner_tier=classified.runner_tier,
        runner_chain=classified.runner_chain,
        metric_mode=classified.metric_mode,
        is_unilateral=classified.is_unilateral,
        thumb_path=thumb_path,
        gif_path=gif_path,
        media_attribution=attribution,
    )


def _resolve_local_json(local_path: str) -> tuple[Path, Path]:
    candidate = Path(local_path).expanduser().resolve()
    if candidate.is_file():
        root = candidate.parent.parent if candidate.parent.name == "data" else candidate.parent
        return candidate, root
    for rel in (candidate / "data" / "exercises.json", candidate / "exercises.json"):
        if rel.is_file():
            return rel, candidate
    raise FileNotFoundError(f"未在 {candidate} 找到 exercises.json")


async def load_dataset_records(
    req: DatasetImportRequest,
) -> tuple[list[dict[str, object]], Path | None]:
    if req.source == "local":
        if not req.local_path:
            raise ValueError("选择本地数据源时必须提供路径")
        json_file, local_root = _resolve_local_json(req.local_path)
        payload = await asyncio.to_thread(json_file.read_text, encoding="utf-8")
        data = json.loads(payload)
        if not isinstance(data, list):
            raise ValueError("exercises.json 顶层必须是数组")
        return [item for item in data if isinstance(item, dict)], local_root

    async with httpx.AsyncClient(timeout=45.0, follow_redirects=True) as client:
        resp = await client.get(req.remote_json_url)
        resp.raise_for_status()
        data = resp.json()
    if not isinstance(data, list):
        raise ValueError("远程 exercises.json 顶层必须是数组")
    return [item for item in data if isinstance(item, dict)], None


UpsertCallback = Callable[[list[NormalizedExerciseRow]], Awaitable[int]]


class DatasetImportCoordinator:
    """Serializes exercises-dataset imports and tracks latest sync progress."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self.progress = DatasetImportProgress()

    async def run_import(
        self,
        req: DatasetImportRequest,
        upsert_fn: UpsertCallback,
    ) -> DatasetImportProgress:
        async with self._lock:
            self.progress = DatasetImportProgress(
                state="running",
                source=req.source,
                include_media=req.include_media,
            )
            try:
                raw_items, local_root = await load_dataset_records(req)
                rows = [r for raw in raw_items if (r := normalize_dataset_record(raw)) is not None]
                synced_assets: set[str] = set()
                if req.include_media:
                    candidates = [
                        p
                        for row in rows
                        for p in (row.thumb_path, row.gif_path)
                        if p is not None
                    ]
                    synced_assets = await sync_media_assets(
                        candidates,
                        source=req.source,
                        local_root=local_root,
                    )
                final_rows = [
                    NormalizedExerciseRow(
                        external_id=r.external_id,
                        name_en=r.name_en,
                        name_cn=r.name_cn,
                        category=r.category,
                        body_part=r.body_part,
                        target_muscle=r.target_muscle,
                        primary_muscles=r.primary_muscles,
                        secondary_muscles=r.secondary_muscles,
                        equipment=r.equipment,
                        movement_pattern=r.movement_pattern,
                        instructions=r.instructions,
                        instruction_steps=r.instruction_steps,
                        runner_tier=r.runner_tier,
                        runner_chain=r.runner_chain,
                        metric_mode=r.metric_mode,
                        is_unilateral=r.is_unilateral,
                        thumb_path=(
                            r.thumb_path
                            if req.include_media and r.thumb_path in synced_assets
                            else None
                        ),
                        gif_path=(
                            r.gif_path
                            if req.include_media and r.gif_path in synced_assets
                            else None
                        ),
                        media_attribution=r.media_attribution,
                    )
                    for r in rows
                ]
                count = await upsert_fn(final_rows)
                self.progress = DatasetImportProgress(
                    state="completed",
                    source=req.source,
                    include_media=req.include_media,
                    imported_count=count,
                    media_synced_count=len(synced_assets),
                )
            except (OSError, ValueError, httpx.HTTPError) as exc:
                self.progress = DatasetImportProgress(
                    state="failed",
                    source=req.source,
                    include_media=req.include_media,
                    error=str(exc),
                )
            return self.progress


_COORDINATOR = DatasetImportCoordinator()


def get_import_coordinator() -> DatasetImportCoordinator:
    return _COORDINATOR
