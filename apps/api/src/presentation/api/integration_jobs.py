"""Sync job endpoints: the current job, cancelling one, and retrying its failures."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, HTTPException, status

from application.integrations import sync_job_lock
from application.integrations.sync_retry import UnknownSyncJobError, retry_job_errors
from presentation.api.integration_contracts import (
    SyncJobResponse,
    SyncJobRetryRequest,
    SyncJobRetryResponse,
)
from presentation.api.integration_helpers import (
    connected_row,
    decrypt_credentials,
    validate_source,
)
from presentation.api.integrations import AthleteDep, JobRepoDep, RepoDep

router = APIRouter(prefix="/integrations", tags=["integrations"])


@router.get("/{source}/jobs/current", response_model=SyncJobResponse | None)
async def current_sync_job(
    source: str,
    athlete: AthleteDep,
    job_repo: JobRepoDep,
) -> SyncJobResponse | None:
    """Latest job for this source, running or finished."""
    validate_source(source)
    _ = await job_repo.sweep_stale(athlete.id, source)
    row = await job_repo.get_current(athlete.id, source)
    return None if row is None else SyncJobResponse.model_validate(row)


@router.get("/{source}/jobs/{job_id}", response_model=SyncJobResponse)
async def sync_job_by_id(
    source: str, job_id: UUID, athlete: AthleteDep, job_repo: JobRepoDep
) -> SyncJobResponse:
    """The job a trigger returned, so progress is followed by id rather than by "current"."""
    validate_source(source)
    row = await job_repo.get(athlete.id, job_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="同步任务不存在")
    return SyncJobResponse.model_validate(row)


@router.post("/{source}/jobs/{job_id}/cancel", response_model=SyncJobResponse)
async def cancel_sync_job(
    source: str,
    job_id: UUID,
    athlete: AthleteDep,
    job_repo: JobRepoDep,
) -> SyncJobResponse:
    """Ask a running job to stop; the runner honours it at the next phase boundary."""
    validate_source(source)
    row = await job_repo.request_cancel(athlete.id, job_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="没有可取消的同步任务")
    return SyncJobResponse.model_validate(row)


@router.post("/{source}/jobs/{job_id}/retry", response_model=SyncJobRetryResponse)
async def retry_sync_job(
    source: str,
    job_id: UUID,
    payload: SyncJobRetryRequest,
    athlete: AthleteDep,
    repo: RepoDep,
) -> SyncJobRetryResponse:
    """Retry only the items of one error type that a finished job left behind."""
    validate_source(source)
    credentials_data = decrypt_credentials(await connected_row(repo, athlete.id, source))
    try:
        outcome = await retry_job_errors(
            athlete.id, source, job_id, payload.kind, payload.activity_id, credentials_data
        )
    except UnknownSyncJobError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except sync_job_lock.ExecutorBusyError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    return SyncJobRetryResponse(kind=outcome.kind, retried=outcome.retried, failed=outcome.failed)
