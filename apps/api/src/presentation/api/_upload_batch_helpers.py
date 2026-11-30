"""Batch-upload processing helpers for activities router."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, UploadFile

from application.activities.upload import UploadChange, record_upload
from infrastructure.parsing.models import FitSample
from infrastructure.repositories.activity import ActivityRepo
from presentation.api._upload_helpers import (
    file_type,
    parse_upload,
    streams_from_samples,
    summary_from_samples,
)
from presentation.api.schemas_core import BatchUploadItem

BATCH_MAX_FILE_BYTES = 50 * 1024 * 1024  # 50 MB per file


class _BatchError(Exception):
    """Internal control-flow signal for per-file failures during batch upload."""


async def process_one_upload(
    upload: UploadFile, athlete_id: UUID, repo: ActivityRepo
) -> tuple[BatchUploadItem, int | None]:
    filename = upload.filename or "unknown"
    try:
        change = await _attempt_upload(upload, athlete_id, repo)
    except _BatchError as failure:
        return BatchUploadItem(filename=filename, status="failed", error=str(failure)), None
    result = BatchUploadItem(
        filename=filename,
        status="duplicate" if change.row.get("deduplicated") else "success",
        activity_id=str(change.row["activity_id"]),
    )
    return result, change.generation


async def _attempt_upload(
    upload: UploadFile, athlete_id: UUID, repo: ActivityRepo
) -> UploadChange:
    try:
        data = await upload.read()
    except Exception as exc:
        raise _BatchError(f"read error: {exc}") from exc
    samples, metadata, ftype, laps = _parse_one(filename=upload.filename or "unknown", data=data)
    summary = summary_from_samples(samples, ftype, upload.filename, metadata)
    streams = streams_from_samples(samples)
    try:
        return await record_upload(athlete_id, repo, summary, streams, laps)
    except Exception as exc:
        raise _BatchError(f"store error: {exc}") from exc


def _parse_one(
    filename: str, data: bytes
) -> tuple[list[FitSample], dict[str, object], str, list[dict[str, object]]]:
    if len(data) > BATCH_MAX_FILE_BYTES:
        raise _BatchError(f"file exceeds {BATCH_MAX_FILE_BYTES} byte limit")
    try:
        ftype = file_type(filename)
        samples, metadata, laps = parse_upload(data, ftype)
    except HTTPException as exc:
        raise _BatchError(str(exc.detail)) from exc
    except Exception as exc:
        raise _BatchError(f"corrupt file: {exc}") from exc
    if not samples:
        raise _BatchError("activity file has no samples")
    return samples, metadata, ftype, laps
