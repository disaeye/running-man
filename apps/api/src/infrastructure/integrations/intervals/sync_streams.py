"""从 Intervals.icu 获取 FIT 流并保存活动分段、GPS 轨迹与训练效益。"""

from __future__ import annotations

import asyncio
from collections.abc import Sequence

import psycopg

from infrastructure.integrations.intervals.sync_helpers import (
    fit_samples_to_stream_rows,
)
from infrastructure.integrations.intervals.sync_laps import (
    upsert_laps_sync,
    upstream_activity_id,
)
from infrastructure.integrations.intervals.sync_types import (
    ActivityFitClient,
    StreamProgress,
    StreamSyncError,
    StreamSyncResult,
)
from infrastructure.parsing.fit_parser import FitSample, parse_fit
from infrastructure.polyline_encoder import encode_polyline
from infrastructure.repositories.activity_streams import (
    bulk_insert,
    existing_stream_activity_ids,
)
from infrastructure.repositories.training_effects import persist_training_effects

_MAX_POLYLINE_POINTS = 255
_DOWNLOAD_CONCURRENCY = 4


def _encode_fit_polyline(samples: Sequence[FitSample]) -> str | None:
    coords: list[tuple[float, float]] = []
    for sample in samples:
        lat = sample.lat
        lon = sample.lon
        if lat is None or lon is None:
            continue
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            continue
        if abs(lat) <= 0.0001 and abs(lon) <= 0.0001:
            continue
        if not coords or abs(coords[-1][0] - lat) > 1e-6 or abs(coords[-1][1] - lon) > 1e-6:
            coords.append((lat, lon))
    if len(set(coords)) < 2:
        return None
    if len(coords) > _MAX_POLYLINE_POINTS:
        step = (len(coords) - 1) / (_MAX_POLYLINE_POINTS - 1)
        coords = [coords[round(i * step)] for i in range(_MAX_POLYLINE_POINTS)]
    return encode_polyline(coords)


def _persist_route_polyline(
    conn: psycopg.Connection,
    athlete_id: int | str,
    activity_id: str,
    samples: Sequence[FitSample],
) -> None:
    polyline = _encode_fit_polyline(samples)
    if not polyline:
        return
    with conn.cursor() as cur:
        _ = cur.execute(
            """
            UPDATE activity_summary
            SET summary_polyline = COALESCE(NULLIF(summary_polyline, ''), %s),
                has_gps = TRUE
            WHERE athlete_id = %s AND activity_id = %s
            """,
            (polyline, athlete_id, activity_id),
        )


async def sync_activity_streams(
    athlete_id: int | str,
    client: ActivityFitClient,
    conn: psycopg.Connection,
    activity_ids: Sequence[str],
    force: bool = False,
    on_progress: StreamProgress | None = None,
) -> StreamSyncResult:
    """下载每场活动的 FIT 流，写入采样点、GPS 轨迹、分段与设备训练效益。"""
    if not activity_ids:
        return StreamSyncResult(inserted=0, errors=())

    already_present = (
        set() if force else existing_stream_activity_ids(conn, athlete_id, activity_ids)
    )
    pending_ids: list[str] = []
    for activity_id in activity_ids:
        if activity_id in already_present:
            if on_progress is not None:
                on_progress(activity_id, 0)
            continue
        pending_ids.append(activity_id)

    if not pending_ids:
        return StreamSyncResult(inserted=0, errors=())

    errors: list[StreamSyncError] = []
    download_targets: list[tuple[str, str]] = []
    for activity_id in pending_ids:
        try:
            remote_id = upstream_activity_id(conn, athlete_id, activity_id)
            download_targets.append((activity_id, remote_id))
        except Exception as error:
            errors.append(StreamSyncError(activity_id=activity_id, message=str(error)))

    sem = asyncio.Semaphore(_DOWNLOAD_CONCURRENCY)

    async def _download_one(
        activity_id: str, remote_id: str
    ) -> tuple[str, bytes | None, Exception | None]:
        async with sem:
            try:
                return activity_id, await client.download_fit(remote_id), None
            except Exception as error:
                return activity_id, None, error

    downloaded = await asyncio.gather(
        *(_download_one(activity_id, remote_id) for activity_id, remote_id in download_targets)
    )

    inserted = 0
    for activity_id, fit_bytes, download_err in downloaded:
        if download_err is not None or fit_bytes is None:
            errors.append(
                StreamSyncError(
                    activity_id=activity_id,
                    message=str(download_err or "empty FIT payload"),
                )
            )
            continue
        try:
            result = parse_fit(fit_bytes)
            if not result.samples:
                continue
            rows = fit_samples_to_stream_rows(result.samples)
            # Open the outer transaction even when this is the first item.
            # The per-item transaction below must be a savepoint, not a commit.
            if conn.info.transaction_status == psycopg.pq.TransactionStatus.IDLE:
                conn.execute("SELECT 1")
            with conn.transaction():
                activity_inserted = bulk_insert(conn, athlete_id, activity_id, rows)
                _persist_route_polyline(conn, athlete_id, activity_id, result.samples)
                upsert_laps_sync(conn, athlete_id, activity_id, result.laps)
                persist_training_effects(conn, athlete_id, activity_id, result.session)
        except Exception as error:
            errors.append(StreamSyncError(activity_id=activity_id, message=str(error)))
            continue
        inserted += activity_inserted
        if on_progress is not None:
            # A checkpoint failure or cancellation belongs to the job, not
            # to the FIT download. Never swallow it as an item error.
            on_progress(activity_id, activity_inserted)
    return StreamSyncResult(inserted=inserted, errors=tuple(errors))
