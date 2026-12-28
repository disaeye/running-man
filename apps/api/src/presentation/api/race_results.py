from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status

from infrastructure.auth.models import Athlete
from infrastructure.repositories.marathons import MarathonCatalogRepo
from infrastructure.repositories.race_results import RaceResultPassportMeta, RaceResultRepo
from presentation.api.race_results_contracts import RaceResultCreate, RaceResultResponse
from presentation.auth.deps import get_current_athlete
from presentation.errors import NotFoundError

router = APIRouter(prefix="/race-results", tags=["race-results"])


def get_race_results_repo() -> RaceResultRepo:
    return RaceResultRepo()


@router.get("", response_model=list[RaceResultResponse])
async def list_race_results(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[RaceResultRepo, Depends(get_race_results_repo)],
) -> list[RaceResultResponse]:
    results = await repo.list_for_athlete(athlete.id)
    return [RaceResultResponse.model_validate(result) for result in results]


@router.post("", response_model=RaceResultResponse, status_code=status.HTTP_201_CREATED)
async def create_race_result(
    payload: RaceResultCreate,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[RaceResultRepo, Depends(get_race_results_repo)],
) -> RaceResultResponse:
    a1_certified = payload.a1_certified
    if not a1_certified and payload.marathon_event_key:
        ev = await MarathonCatalogRepo().get_event(payload.marathon_event_key)
        certs = ev.get("certifications") if ev else None
        if isinstance(certs, list) and "CAA_A1" in certs:
            a1_certified = True
    result = await repo.create(
        athlete.id,
        payload.event_name,
        payload.distance_category,
        payload.time_s,
        payload.race_date,
        a1_certified,
        payload.activity_id,
        passport=RaceResultPassportMeta(
            marathon_event_key=payload.marathon_event_key,
            marathon_edition_id=payload.marathon_edition_id,
            bib_number=payload.bib_number,
            gun_time_s=payload.gun_time_s,
            notes=payload.notes,
        ),
    )
    return RaceResultResponse.model_validate(result)


@router.delete("/{result_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_race_result(
    result_id: UUID,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[RaceResultRepo, Depends(get_race_results_repo)],
) -> Response:
    if not await repo.delete(athlete.id, result_id):
        raise NotFoundError("race result not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
