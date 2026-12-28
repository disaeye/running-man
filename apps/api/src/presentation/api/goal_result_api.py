"""比赛结案：候选活动的匹配与实际完赛成绩的写入。"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field

from domain.race.passport import distance_category_for_meters
from infrastructure.auth.models import Athlete
from infrastructure.repositories.goal_race_results import GoalRaceRepo
from infrastructure.repositories.goals import GoalsRepo
from infrastructure.repositories.marathons import MarathonCatalogRepo
from infrastructure.repositories.race_results import RaceResultPassportMeta, RaceResultRepo
from presentation.api.goal_schemas import GoalResponse
from presentation.auth.deps import get_current_athlete
from presentation.errors import NotFoundError

router = APIRouter(prefix="/goals", tags=["goals"])


def get_goals_repo() -> GoalsRepo:
    return GoalsRepo()


class GoalRaceCandidate(BaseModel):
    """比赛日附近可作为结案依据的活动。"""

    model_config = ConfigDict(extra="forbid", frozen=True)

    activity_id: str
    start_time: datetime
    sport: str
    name: str | None = None
    distance_m: float | None = None
    duration_s: int | None = None
    is_race: bool = False


class GoalRaceCandidateList(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    candidates: list[GoalRaceCandidate]


class GoalResultCreate(BaseModel):
    """比赛结案：活动与完赛用时至少提供一个。"""

    model_config = ConfigDict(extra="forbid", frozen=True)

    activity_id: str | None = None
    finish_time_s: int | None = Field(default=None, ge=60, le=172_800)
    stamp_passport: bool = True


async def _require_event_goal(
    repo: GoalsRepo, athlete_id: UUID, goal_id: UUID
) -> dict[str, object]:
    goal = await repo.get(athlete_id, goal_id)
    if goal is None:
        raise NotFoundError("goal not found")
    if str(goal.get("type")) != "event":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="只有比赛目标可以记录比赛结果",
        )
    return goal


def _distance_or_none(distance: object) -> float | None:
    """目标距离转 float；缺值或类型不对时返回 None。"""
    if isinstance(distance, int | float) and not isinstance(distance, bool):
        return float(distance)
    return None


async def _stamp_passport_from_goal(
    athlete_id: UUID,
    goal: dict[str, object],
    finish_time_s: int,
    activity_id: str | None,
) -> None:
    category = distance_category_for_meters(_distance_or_none(goal.get("race_distance_m")))
    race_day = goal.get("target_date")
    if category is None or not isinstance(race_day, date):
        return
    event_key_raw = goal.get("marathon_event_key")
    edition_id_raw = goal.get("marathon_edition_id")
    event_key = str(event_key_raw) if event_key_raw else None
    edition_uuid = UUID(str(edition_id_raw)) if edition_id_raw else None
    a1 = False
    if event_key:
        ev = await MarathonCatalogRepo().get_event(event_key)
        certs = ev.get("certifications") if ev else None
        a1 = isinstance(certs, list) and "CAA_A1" in certs
    _ = await RaceResultRepo().create(
        athlete_id,
        str(goal.get("title") or "比赛记录"),
        category,
        finish_time_s,
        race_day,
        a1,
        activity_id,
        passport=RaceResultPassportMeta(
            marathon_event_key=event_key,
            marathon_edition_id=edition_uuid,
        ),
    )


@router.get("/{goal_id}/race-candidates", response_model=GoalRaceCandidateList)
async def list_race_candidates(
    goal_id: UUID,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[GoalsRepo, Depends(get_goals_repo)],
) -> GoalRaceCandidateList:
    """比赛日 ±1 天内可作为结案依据的活动。"""
    goal = await _require_event_goal(repo, athlete.id, goal_id)
    target = goal.get("target_date")
    if not isinstance(target, date):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="目标没有比赛日期，无法匹配活动",
        )
    race_day: date = target
    distance = goal.get("race_distance_m")
    rows = await GoalRaceRepo().race_candidates(
        athlete.id, goal_id, race_day, _distance_or_none(distance)
    )
    return GoalRaceCandidateList(candidates=[GoalRaceCandidate.model_validate(row) for row in rows])


@router.post("/{goal_id}/result", response_model=GoalResponse)
async def record_race_result(
    goal_id: UUID,
    payload: GoalResultCreate,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[GoalsRepo, Depends(get_goals_repo)],
) -> GoalResponse:
    """写入实际完赛成绩并把目标结案为已达成。"""
    goal = await _require_event_goal(repo, athlete.id, goal_id)
    if payload.activity_id is None and payload.finish_time_s is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="请提供比赛活动或完赛用时",
        )
    finish_time_s = payload.finish_time_s
    activity_id = payload.activity_id
    if activity_id is not None:
        target = goal.get("target_date")
        if not isinstance(target, date):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="目标没有比赛日期，无法匹配活动",
            )
        candidates = await GoalRaceRepo().race_candidates(
            athlete.id, goal_id, target, _distance_or_none(goal.get("race_distance_m"))
        )
        known = {str(row.get("activity_id")): row for row in candidates}
        if activity_id not in known:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="这个活动不在比赛日范围内，不能作为结案依据",
            )
        if finish_time_s is None and isinstance(known[activity_id].get("duration_s"), int):
            finish_time_s = int(str(known[activity_id]["duration_s"]))
    row = await GoalRaceRepo().record_race_result(athlete.id, goal_id, finish_time_s, activity_id)
    if row is None:
        raise NotFoundError("goal not found")
    if payload.stamp_passport and finish_time_s is not None:
        await _stamp_passport_from_goal(athlete.id, goal, finish_time_s, activity_id)
    return GoalResponse.model_validate(row)
