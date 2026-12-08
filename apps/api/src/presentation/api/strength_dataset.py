"""Routes for exercises-dataset import, status, optional GIF media cache, and file serving."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import FileResponse

from application.strength import (
    DatasetImportCoordinator,
    DatasetImportRequest,
    clear_media_files,
    get_import_coordinator,
    media_cache_stats,
    resolve_safe_media_file,
)
from infrastructure.auth.models import Athlete
from infrastructure.repositories.strength_dataset import StrengthDatasetRepo
from presentation.api.strength_v2_schemas import (
    DatasetImportRequestBody,
    DatasetImportResponse,
    DatasetStatusResponse,
)
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/strength", tags=["strength"])

_ATTRIBUTION = "© Gym visual (hasaneyldrm/exercises-dataset)"


def _dataset_repo() -> StrengthDatasetRepo:
    return StrengthDatasetRepo()


async def _build_status(
    repo: StrengthDatasetRepo,
    coord: DatasetImportCoordinator,
) -> DatasetStatusResponse:
    counts = await repo.get_status()
    prog = coord.progress
    cache = media_cache_stats()
    return DatasetStatusResponse(
        total_exercises=counts["total_exercises"],
        runner_exercises=counts["runner_exercises"],
        dataset_exercises=counts["dataset_exercises"],
        with_media_count=counts["with_media_count"],
        cached_media_files=cache.files_count,
        cached_media_bytes=cache.total_bytes,
        import_state=prog.state,
        last_imported_count=prog.imported_count,
        last_media_synced_count=prog.media_synced_count,
        last_error=prog.error,
        attribution=_ATTRIBUTION,
    )


@router.get("/dataset/status", response_model=DatasetStatusResponse)
async def get_dataset_status(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthDatasetRepo, Depends(_dataset_repo)],
    coord: Annotated[DatasetImportCoordinator, Depends(get_import_coordinator)],
) -> DatasetStatusResponse:
    _ = athlete
    return await _build_status(repo, coord)


@router.post("/dataset/import", response_model=DatasetImportResponse)
async def import_exercise_dataset(
    payload: DatasetImportRequestBody,
    background_tasks: BackgroundTasks,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthDatasetRepo, Depends(_dataset_repo)],
    coord: Annotated[DatasetImportCoordinator, Depends(get_import_coordinator)],
) -> DatasetImportResponse:
    _ = athlete
    req = DatasetImportRequest(
        source=payload.source,
        local_path=payload.local_path,
        include_media=payload.include_media,
    )
    if payload.run_async:
        coord.progress.state = "running"
        coord.progress.source = payload.source
        coord.progress.include_media = payload.include_media
        coord.progress.error = None
        background_tasks.add_task(coord.run_import, req, repo.upsert_exercises)
        status_snapshot = await _build_status(repo, coord)
        return DatasetImportResponse(
            state="running",
            source=payload.source,
            include_media=payload.include_media,
            imported_count=0,
            media_synced_count=0,
            status=status_snapshot,
        )

    progress = await coord.run_import(req, repo.upsert_exercises)
    status_snapshot = await _build_status(repo, coord)
    return DatasetImportResponse(
        state=progress.state,
        source=progress.source,
        include_media=progress.include_media,
        imported_count=progress.imported_count,
        media_synced_count=progress.media_synced_count,
        error=progress.error,
        status=status_snapshot,
    )


@router.delete("/dataset/media", response_model=DatasetStatusResponse)
async def clear_exercise_dataset_media(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthDatasetRepo, Depends(_dataset_repo)],
    coord: Annotated[DatasetImportCoordinator, Depends(get_import_coordinator)],
) -> DatasetStatusResponse:
    _ = athlete
    clear_media_files()
    await repo.clear_media_paths()
    return await _build_status(repo, coord)


@router.get("/media/{kind}/{filename}", include_in_schema=False)
async def serve_exercise_media(kind: str, filename: str) -> FileResponse:
    resolved = resolve_safe_media_file(kind, filename)
    if resolved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="media not found")
    is_gif = kind == "videos" or resolved.suffix.lower() == ".gif"
    media_type = "image/gif" if is_gif else "image/jpeg"
    return FileResponse(
        resolved,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=604800"},
    )
