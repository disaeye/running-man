"""Request/response models for workouts and strength training.

Split out of ``presentation.api.schemas`` to keep each module within the
repository's file-size limit. These models cover workout templates, planned
workout prediction, the exercise library, and logged strength sets.
"""

from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from presentation.api.schemas_run import WorkoutTemplateSegment

MODEL_CONFIG = ConfigDict(extra="ignore", frozen=True)


class WorkoutPredictionRequest(BaseModel):
    model_config = MODEL_CONFIG
    historical_daily_tss: dict[date, float]
    planned_workouts: dict[date, float]
    current_ctl: float
    current_atl: float
    horizon_days: int = 28


class WorkoutPredictionPoint(BaseModel):
    day: date
    projected_tss: float
    projected_ctl: float
    projected_atl: float
    projected_tsb: float
    projected_acwr: float | None
    is_overtraining_risk: bool
    is_high_load_risk: bool
    is_fresh: bool


class WorkoutTemplateCreate(BaseModel):
    name: str
    sport: str | None = "Run"
    goal_type: str | None = None
    segments: list[WorkoutTemplateSegment]
    predicted_tss: float | None = None


class WorkoutTemplateUpdate(BaseModel):
    name: str | None = None
    sport: str | None = None
    goal_type: str | None = None
    segments: list[WorkoutTemplateSegment] | None = None
    predicted_tss: float | None = None


class WorkoutTemplateResponse(BaseModel):
    template_id: UUID
    athlete_id: UUID | None = None
    name: str
    sport: str
    goal_type: str | None = None
    segments: list[WorkoutTemplateSegment] | None = None
    predicted_tss: float | None = None
    source: str
    created_at: datetime


class ExerciseLibraryItem(BaseModel):
    id: int
    name_cn: str
    name_en: str
    category: str
    primary_muscles: list[str]
    secondary_muscles: list[str] | None = None
    equipment: str | None = None
    movement_pattern: str | None = None
    instructions: str | None = None
    common_mistakes: str | None = None
    difficulty: str | None = None
    external_id: str | None = None
    body_part: str | None = None
    target_muscle: str | None = None
    instruction_steps: list[str] | None = None
    runner_tier: str = "general"
    runner_chain: str | None = None
    metric_mode: str = "weight_reps"
    is_unilateral: bool = False
    thumb_url: str | None = None
    gif_url: str | None = None
    media_attribution: str | None = None


class WorkoutCreate(BaseModel):
    date: date
    name: str | None = None


class WorkoutCreateResponse(BaseModel):
    activity_id: str


class StrengthActivityResponse(BaseModel):
    activity_id: str
    start_time: datetime
    name: str | None = None
    duration_s: int | None = None
    has_training_content: bool
    exercise_count: int
    set_count: int


class WorkoutExerciseCreate(BaseModel):
    exercise_id: int
    order_index: int | None = None
    notes: str | None = None


class WorkoutExerciseUpdate(BaseModel):
    notes: str | None = None
    order_index: int | None = None


class WorkoutExerciseResponse(BaseModel):
    id: int
    activity_id: str
    athlete_id: UUID
    exercise_id: int
    order_index: int
    notes: str | None = None
    created_at: datetime
    name_cn: str | None = None
    name_en: str | None = None
    category: str | None = None
    primary_muscles: list[str] | None = None
    secondary_muscles: list[str] | None = None
    equipment: str | None = None
    movement_pattern: str | None = None


class SetCreate(BaseModel):
    weight_kg: float = Field(ge=0)
    reps: int = Field(gt=0)
    duration_s: int | None = Field(default=None, gt=0)
    is_per_side: bool = False
    rpe: float | None = Field(default=None, ge=1, le=10)
    set_type: str | None = None
    rest_seconds: int | None = None


class SetUpdate(BaseModel):
    weight_kg: float | None = Field(default=None, ge=0)
    reps: int | None = Field(default=None, gt=0)
    duration_s: int | None = Field(default=None, gt=0)
    is_per_side: bool | None = None
    rpe: float | None = Field(default=None, ge=1, le=10)
    set_type: str | None = None
    rest_seconds: int | None = None
    completed: bool | None = None


class SetResponse(BaseModel):
    id: int
    workout_exercise_id: int
    athlete_id: UUID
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
    created_at: datetime
