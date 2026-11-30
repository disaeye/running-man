"""Unit tests for exercises-dataset translation, taxonomy classification, and optional media."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from application.strength import (
    DatasetImportCoordinator,
    DatasetImportRequest,
    NormalizedExerciseRow,
    clear_media_files,
    media_cache_stats,
    normalize_dataset_record,
    relative_media_url,
    resolve_safe_media_file,
)
from domain.strength import (
    RUNNER_PRESET_TEMPLATES,
    classify_exercise,
    translate_body_part_category,
    translate_equipment,
    translate_exercise_name_cn,
)

pytestmark = pytest.mark.no_db


def test_lexicon_and_taxonomy_classify_runner_movements() -> None:
    assert translate_equipment("barbell") == "杠铃"
    assert translate_equipment("resistance band") == "弹力带"
    assert translate_body_part_category("lower legs") == "腿"
    assert translate_exercise_name_cn("Single-Leg Calf Raise") == "单腿提踵"
    assert translate_exercise_name_cn("Barbell Romanian Deadlift") == "杠铃罗马尼亚硬拉"

    bridge_variants = {
        translate_exercise_name_cn("glute bridge march"),
        translate_exercise_name_cn("glute bridge two legs on bench (male)"),
        translate_exercise_name_cn("low glute bridge on floor"),
        translate_exercise_name_cn("Single-Leg Glute Bridge"),
        translate_exercise_name_cn("barbell glute bridge"),
        translate_exercise_name_cn("barbell glute bridge two legs on bench (male)"),
    }
    assert len(bridge_variants) == 6

    calf = classify_exercise(
        "Single-Leg Calf Raise",
        body_part="lower legs",
        target="calves",
        secondary_muscles=["soleus"],
        equipment="body weight",
    )
    assert calf.runner_tier == "runner_core"
    assert calf.runner_chain == "calf_ankle"
    assert calf.is_unilateral is True
    assert calf.metric_mode == "weight_reps"

    side_plank = classify_exercise(
        "Side Plank",
        body_part="waist",
        target="obliques",
        secondary_muscles=["gluteus medius"],
        equipment="body weight",
    )
    assert side_plank.runner_tier == "runner_core"
    assert side_plank.runner_chain == "core_anti_rot"
    assert side_plank.metric_mode == "duration"
    assert side_plank.is_unilateral is True


def test_presets_cover_four_runner_focus_blocks() -> None:
    assert len(RUNNER_PRESET_TEMPLATES) == 4
    keys = {t.template_key for t in RUNNER_PRESET_TEMPLATES}
    assert keys == {
        "runner_injury_prevention",
        "runner_max_strength",
        "runner_calf_achilles",
        "runner_hip_stability",
    }


def test_normalize_record_extracts_zh_steps_and_safe_media() -> None:
    row = normalize_dataset_record(
        {
            "id": "0042",
            "name": "single-leg calf raise",
            "body_part": "lower legs",
            "target": "calves",
            "secondary_muscles": ["soleus"],
            "equipment": "dumbbell",
            "instructions": {"zh": "站姿单脚前脚掌踩在台阶上完成提踵。"},
            "instruction_steps": {"zh": ["保持骨盆水平", "缓慢离心下放2秒"]},
            "image": "images/0042-calf.jpg",
            "gif_url": "videos/0042-calf.gif",
            "attribution": "© Gym visual — https://gymvisual.com/",
        }
    )
    assert row is not None
    assert row.external_id == "exdb:0042"
    assert row.name_cn == "单腿提踵"
    assert row.category == "腿"
    assert row.equipment == "哑铃"
    assert row.instruction_steps == ["保持骨盆水平", "缓慢离心下放2秒"]
    assert row.thumb_path == "images/0042-calf.jpg"
    assert row.gif_path == "videos/0042-calf.gif"
    assert relative_media_url(row.gif_path) == "/api/v1/strength/media/videos/0042-calf.gif"
    assert relative_media_url("../etc/passwd") is None


@pytest.mark.asyncio
async def test_local_dataset_importer_skips_or_syncs_media(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dataset_dir = tmp_path / "exercises-dataset"
    (dataset_dir / "data").mkdir(parents=True)
    (dataset_dir / "images").mkdir(parents=True)
    (dataset_dir / "videos").mkdir(parents=True)
    (dataset_dir / "images" / "0001-squat.jpg").write_bytes(b"jpg-bytes")
    (dataset_dir / "videos" / "0001-squat.gif").write_bytes(b"GIF89a-fake")

    sample = [
        {
            "id": "0001",
            "name": "barbell full squat",
            "body_part": "upper legs",
            "target": "quads",
            "secondary_muscles": ["glutes", "hamstrings"],
            "equipment": "barbell",
            "instructions": {"zh": "双脚与肩同宽屈髋屈膝下蹲。"},
            "instruction_steps": {"zh": ["核心收紧", "膝盖对齐脚尖"]},
            "image": "images/0001-squat.jpg",
            "gif_url": "videos/0001-squat.gif",
        }
    ]
    (dataset_dir / "data" / "exercises.json").write_text(json.dumps(sample), encoding="utf-8")

    media_dest = tmp_path / "cache"
    monkeypatch.setenv("EXERCISE_MEDIA_DIR", str(media_dest))

    captured: list[NormalizedExerciseRow] = []

    async def fake_upsert(rows: list[NormalizedExerciseRow]) -> int:
        captured.clear()
        captured.extend(rows)
        return len(rows)

    coord = DatasetImportCoordinator()
    prog_no_media = await coord.run_import(
        DatasetImportRequest(source="local", local_path=str(dataset_dir), include_media=False),
        fake_upsert,
    )
    assert prog_no_media.state == "completed"
    assert prog_no_media.imported_count == 1
    assert prog_no_media.media_synced_count == 0
    assert captured[0].thumb_path is None
    assert captured[0].gif_path is None
    assert media_cache_stats().files_count == 0

    prog_with_media = await coord.run_import(
        DatasetImportRequest(source="local", local_path=str(dataset_dir), include_media=True),
        fake_upsert,
    )
    assert prog_with_media.state == "completed"
    assert prog_with_media.media_synced_count == 2
    assert captured[0].thumb_path == "images/0001-squat.jpg"
    assert captured[0].gif_path == "videos/0001-squat.gif"
    assert resolve_safe_media_file("videos", "0001-squat.gif") is not None
    assert resolve_safe_media_file("videos", "../secret.gif") is None
    assert media_cache_stats().files_count == 2

    removed = clear_media_files()
    assert removed == 2
    assert media_cache_stats().files_count == 0
