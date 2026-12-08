"""One normalized exercises-dataset record, ready to upsert into ``exercise_library``.

A pure data shape shared by the importer (application) and the repository
(infrastructure), so it lives in the domain layer where both may import it.
"""

from __future__ import annotations

from dataclasses import dataclass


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
