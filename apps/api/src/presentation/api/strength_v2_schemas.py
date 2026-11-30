"""Strict Pydantic schemas for strength v2 catalog, sessions, dataset, and kinetic chains."""

from __future__ import annotations

from datetime import date as dt_date
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class ExerciseCatalogItem(BaseModel):
    id: int
    name_cn: str
    name_en: str
    category: str
    primary_muscles: list[str]
    equipment: str | None = None
    target_muscle: str | None = None
    runner_tier: str = "general"
    runner_chain: str | None = None
    metric_mode: str = "weight_reps"
    is_unilateral: bool = False
    has_media: bool = False


class ExerciseCatalogResponse(BaseModel):
    items: list[ExerciseCatalogItem]
    total_matching: int
    runner_count: int
    all_count: int
    offset: int
    limit: int


class PresetTemplateExerciseItem(BaseModel):
    exercise_id: int
    name_cn: str
    name_en: str
    equipment: str | None = None
    runner_chain: str | None = None
    metric_mode: str = "weight_reps"
    is_unilateral: bool = False
    default_sets: int
    default_reps: int
    default_duration_s: int | None = None
    default_weight_kg: float | None = None
    default_rpe: float
    is_per_side: bool = False


class StrengthTemplateItem(BaseModel):
    template_key: str
    title: str
    subtitle: str
    focus_chains: list[str]
    estimated_minutes: int
    exercises: list[PresetTemplateExerciseItem]


class StrengthTemplatesResponse(BaseModel):
    templates: list[StrengthTemplateItem]


class SessionSetPayload(BaseModel):
    weight_kg: float | None = Field(default=None, ge=0)
    reps: int = Field(default=1, ge=1)
    duration_s: int | None = Field(default=None, gt=0)
    is_per_side: bool = False
    rpe: float | None = Field(default=None, ge=1, le=10)
    set_type: str | None = None
    rest_seconds: int | None = Field(default=None, ge=0)
    completed: bool = True


class SessionExercisePayload(BaseModel):
    exercise_id: int = Field(gt=0)
    order_index: int = Field(default=0, ge=0)
    notes: str | None = None
    sets: list[SessionSetPayload] = Field(min_length=1)


class StrengthSessionSaveRequest(BaseModel):
    date: dt_date
    name: str | None = None
    duration_s: int | None = Field(default=None, gt=0, le=86400)
    rpe: int | None = Field(default=None, ge=1, le=10)
    notes: str | None = None
    exercises: list[SessionExercisePayload] = Field(min_length=1)


class StrengthSessionSaveResponse(BaseModel):
    activity_id: str
    date: dt_date
    name: str
    exercise_count: int
    total_sets: int
    total_volume_kg: float


class SessionSetDetail(BaseModel):
    id: int
    set_number: int
    weight_kg: float | None = None
    reps: int
    duration_s: int | None = None
    is_per_side: bool = False
    rpe: float | None = None
    set_type: str | None = None
    rest_seconds: int | None = None
    completed: bool
    estimated_1rm_kg: float | None = None


class SessionExerciseDetail(BaseModel):
    id: int
    exercise_id: int
    order_index: int
    notes: str | None = None
    name_cn: str
    name_en: str
    category: str
    equipment: str | None = None
    runner_tier: str = "general"
    runner_chain: str | None = None
    metric_mode: str = "weight_reps"
    is_unilateral: bool = False
    has_media: bool = False
    sets: list[SessionSetDetail]


class StrengthSessionDetailResponse(BaseModel):
    activity_id: str
    start_time: datetime
    sport: str
    source: str
    name: str | None = None
    duration_s: int | None = None
    avg_hr: int | None = None
    rpe: int | None = None
    source_training_load: float | None = None
    notes: str | None = None
    exercises: list[SessionExerciseDetail]


class KineticChainMetricItem(BaseModel):
    key: str
    label: str
    hard_sets: int
    target_sets: int
    volume_kg: float


class ExerciseProgressionPoint(BaseModel):
    date: dt_date
    best_1rm_kg: float | None = None
    max_weight_kg: float | None = None
    max_duration_s: int | None = None
    sets: int


class ExerciseProgressionSeries(BaseModel):
    exercise_id: int
    name_cn: str
    metric_mode: str
    runner_chain: str | None = None
    points: list[ExerciseProgressionPoint]


class KineticChainAnalyticsResponse(BaseModel):
    window_days: int
    total_hard_sets: int
    total_volume_kg: float
    chains: list[KineticChainMetricItem]
    exercises: list[ExerciseProgressionSeries]


class DatasetStatusResponse(BaseModel):
    total_exercises: int
    runner_exercises: int
    dataset_exercises: int
    with_media_count: int
    cached_media_files: int
    cached_media_bytes: int
    import_state: str
    last_imported_count: int
    last_media_synced_count: int
    last_error: str | None = None
    attribution: str


class DatasetImportRequestBody(BaseModel):
    source: Literal["github", "local"] = "github"
    local_path: str | None = None
    include_media: bool = False
    run_async: bool = False


class DatasetImportResponse(BaseModel):
    state: str
    source: str | None = None
    include_media: bool
    imported_count: int
    media_synced_count: int
    error: str | None = None
    status: DatasetStatusResponse
