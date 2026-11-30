"""Single-transaction strength session save and watch-activity attachment routes."""

from __future__ import annotations

import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from application.strength.session_changes import save_strength_session
from infrastructure.auth.models import Athlete
from infrastructure.repositories.strength_sessions import (
    SessionExerciseInput,
    SessionSetInput,
    StrengthSessionInput,
    StrengthSessionRepo,
)
from presentation.api.strength_v2_schemas import (
    StrengthSessionDetailResponse,
    StrengthSessionSaveRequest,
    StrengthSessionSaveResponse,
)
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/strength", tags=["strength"])


def _session_repo() -> StrengthSessionRepo:
    return StrengthSessionRepo()


def _to_session_input(payload: StrengthSessionSaveRequest) -> StrengthSessionInput:
    exercises = [
        SessionExerciseInput(
            exercise_id=ex.exercise_id,
            order_index=ex.order_index,
            notes=ex.notes,
            sets=[
                SessionSetInput(
                    weight_kg=s.weight_kg,
                    reps=s.reps,
                    duration_s=s.duration_s,
                    rpe=s.rpe,
                    set_type=s.set_type,
                    rest_seconds=s.rest_seconds,
                    is_per_side=s.is_per_side,
                    completed=s.completed,
                )
                for s in ex.sets
            ],
        )
        for ex in payload.exercises
    ]
    return StrengthSessionInput(
        day=payload.date,
        name=payload.name,
        duration_s=payload.duration_s,
        rpe=payload.rpe,
        notes=payload.notes,
        exercises=exercises,
    )


def _extract_notes(raw_data: object) -> str | None:
    if isinstance(raw_data, dict):
        notes = raw_data.get("notes")
        return str(notes) if notes is not None else None
    if isinstance(raw_data, str) and raw_data.strip():
        try:
            parsed = json.loads(raw_data)
            if isinstance(parsed, dict) and parsed.get("notes"):
                return str(parsed["notes"])
        except ValueError:
            return None
    return None


@router.get("/workouts/{activity_id}/session", response_model=StrengthSessionDetailResponse)
async def get_strength_session_detail(
    activity_id: str,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthSessionRepo, Depends(_session_repo)],
) -> StrengthSessionDetailResponse:
    detail = await repo.get_session_detail(athlete.id, activity_id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="workout not found")
    detail["notes"] = _extract_notes(detail.get("raw_data"))
    return StrengthSessionDetailResponse.model_validate(detail)


@router.post(
    "/sessions",
    response_model=StrengthSessionSaveResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_strength_session(
    payload: StrengthSessionSaveRequest,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthSessionRepo, Depends(_session_repo)],
) -> StrengthSessionSaveResponse:
    try:
        saved = await save_strength_session(athlete.id, repo, _to_session_input(payload))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    if saved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="workout not found")
    return StrengthSessionSaveResponse.model_validate(saved)


@router.put(
    "/workouts/{activity_id}/session",
    response_model=StrengthSessionSaveResponse,
)
async def replace_strength_session(
    activity_id: str,
    payload: StrengthSessionSaveRequest,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthSessionRepo, Depends(_session_repo)],
) -> StrengthSessionSaveResponse:
    try:
        saved = await save_strength_session(
            athlete.id, repo, _to_session_input(payload), activity_id=activity_id
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    if saved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="workout not found")
    return StrengthSessionSaveResponse.model_validate(saved)
