"""Large SQL constants and row-param helpers for ActivityRepo.

Split out of activity.py to keep that file under the 250 LOC cap (clean-code.md).
"""

import hashlib
import json
from collections.abc import Sequence
from uuid import UUID

from psycopg import AsyncCursor
from psycopg.rows import DictRow

from domain.ingestion import canonical_stream, canonical_summary


def compute_source_hash(athlete_id: str, start_time: str, distance_m: float | None) -> str:
    time_key = str(start_time)[:16]
    dist_key = str(round((distance_m or 0) / 200))
    raw = f"{athlete_id}|{time_key}|{dist_key}"
    return hashlib.sha256(raw.encode()).hexdigest()


def _summary_params(athlete_id: UUID, summary: dict[str, object]) -> tuple[object, ...]:
    canonical = canonical_summary(summary)
    start_time = canonical["start_time"]
    distance_m = canonical.get("distance_m")
    source_hash = compute_source_hash(str(athlete_id), str(start_time), _as_float(distance_m))
    return (
        canonical["activity_id"],
        athlete_id,
        start_time,
        canonical["sport"],
        canonical.get("distance_m"),
        canonical.get("duration_s"),
        canonical.get("avg_hr"),
        canonical.get("max_hr"),
        canonical.get("avg_power"),
        canonical.get("avg_cadence"),
        canonical.get("avg_speed"),
        canonical.get("elevation_gain_m"),
        canonical.get("calories"),
        canonical.get("external_id") or f"upload:{canonical['activity_id']}",
        canonical.get("source"),
        canonical.get("file_type"),
        canonical.get("device_name"),
        json.dumps(canonical.get("raw_data", {}), ensure_ascii=True),
        source_hash,
        canonical.get("summary_polyline"),
        canonical.get("avg_stride_length_m"),
        canonical.get("avg_lr_balance_pct"),
        str(canonical.get("race", "false")).lower() == "true",
        athlete_id,
    )


def _as_float(value: object) -> float | None:
    return float(value) if isinstance(value, int | float | str) and value != "" else None


def _stream_params(
    athlete_id: UUID, activity_id: object, stream: dict[str, object]
) -> tuple[object, ...]:
    canonical = canonical_stream(stream)
    return (
        canonical["sample_time"],
        activity_id,
        athlete_id,
        canonical["metric_type"],
        canonical["value"],
        canonical.get("lat"),
        canonical.get("lon"),
        canonical.get("alt"),
    )


_UPSERT_UPLOAD_SQL = """
WITH input AS (
    SELECT %s AS activity_id, %s AS athlete_id, %s::timestamptz AS start_time, %s AS sport,
           %s::double precision AS distance_m, %s::integer AS duration_s,
           %s::smallint AS avg_hr, %s::smallint AS max_hr,
           %s::smallint AS avg_power, %s::double precision AS avg_cadence,
           %s::double precision AS avg_speed, %s::double precision AS elevation_gain_m,
            %s::integer AS calories, %s AS external_id, %s AS source, %s AS file_type,
            %s AS device_name, %s::jsonb AS raw_data, %s AS source_hash, %s AS summary_polyline,
            %s::double precision AS avg_stride_length_m,
            %s::double precision AS avg_lr_balance_pct,
            %s::boolean AS is_race,
            -- The athlete's zone, read once here so both RETURNING clauses can turn
            -- start times into local days without another round trip.
            COALESCE((SELECT timezone FROM athletes WHERE id = %s), 'UTC') AS timezone
), existing AS (
    SELECT a.activity_id, a.start_time
    FROM activity_summary a, input i
    WHERE a.athlete_id = i.athlete_id AND a.source = i.source
      AND (a.external_id = i.external_id OR (
          a.external_id IS NULL AND a.activity_id = substring(i.external_id from 8)
      ))
    ORDER BY (a.external_id IS NOT NULL) DESC, a.start_time DESC, a.activity_id
    LIMIT 1
), updated AS (
    UPDATE activity_summary a SET
        start_time = i.start_time,
        sport = i.sport,
        distance_m = i.distance_m,
        duration_s = i.duration_s,
        avg_hr = i.avg_hr,
        max_hr = i.max_hr,
        avg_power = i.avg_power,
        avg_cadence = i.avg_cadence,
        avg_speed = i.avg_speed,
        elevation_gain_m = i.elevation_gain_m,
        calories = i.calories,
        external_id = i.external_id,
        source = i.source,
        file_type = i.file_type,
        device_name = i.device_name,
        raw_data = i.raw_data,
        source_hash = i.source_hash,
        summary_polyline = i.summary_polyline,
        avg_stride_length_m = COALESCE(i.avg_stride_length_m, a.avg_stride_length_m),
        avg_lr_balance_pct = COALESCE(i.avg_lr_balance_pct, a.avg_lr_balance_pct),
        is_race = a.is_race
    FROM existing, input i
    WHERE a.athlete_id = i.athlete_id
      AND a.activity_id = existing.activity_id AND a.start_time = existing.start_time
    RETURNING a.activity_id, a.start_time, a.sport, a.distance_m, a.duration_s,
              a.avg_hr, a.max_hr, a.avg_power, NULL::double precision AS np,
              a.icu_ctl, NULL::double precision AS intensity_factor,
              NULL::double precision AS tss, a.avg_cadence, a.avg_speed,
              a.elevation_gain_m, a.calories, a.external_id, a.source,
              a.file_type, a.device_name, TRUE AS deduplicated,
              existing.start_time AS previous_start_time,
              (existing.start_time AT TIME ZONE i.timezone)::date AS previous_local_day,
              (a.start_time AT TIME ZONE i.timezone)::date AS local_day
), inserted AS (
    INSERT INTO activity_summary
     (activity_id, athlete_id, start_time, sport, distance_m, duration_s,
      avg_hr, max_hr, avg_power, avg_cadence, avg_speed, elevation_gain_m,
      calories, external_id, source, file_type, device_name, raw_data, source_hash, summary_polyline,
      avg_stride_length_m, avg_lr_balance_pct, is_race)
    SELECT activity_id, athlete_id, start_time, sport, distance_m, duration_s,
           avg_hr, max_hr, avg_power, avg_cadence, avg_speed, elevation_gain_m,
           calories, external_id, source, file_type, device_name, raw_data, source_hash, summary_polyline,
           avg_stride_length_m, avg_lr_balance_pct, is_race
    FROM input
    WHERE NOT EXISTS (SELECT 1 FROM updated)
    RETURNING activity_id, start_time, sport, distance_m, duration_s, avg_hr, max_hr,
          avg_power, NULL::double precision AS np, icu_ctl,
          NULL::double precision AS intensity_factor, NULL::double precision AS tss,
          avg_cadence, avg_speed, elevation_gain_m, calories, external_id, source, file_type, device_name,
          FALSE AS deduplicated, NULL::timestamptz AS previous_start_time,
          NULL::date AS previous_local_day,
          (start_time AT TIME ZONE COALESCE(
              (SELECT timezone FROM athletes WHERE id = activity_summary.athlete_id), 'UTC'
          ))::date AS local_day
)
SELECT * FROM updated
UNION ALL
SELECT * FROM inserted
"""


_SELECT_STREAMS_SQL = """
SELECT sample_time, metric_type, value, lat, lon, alt
FROM activity_streams
WHERE athlete_id = %s AND activity_id = %s
  AND sample_time >= %s AND sample_time < %s
ORDER BY sample_time, metric_type
"""

_COPY_STREAM_SQL = """
COPY activity_streams
    (sample_time, activity_id, athlete_id, metric_type, value, lat, lon, alt)
FROM STDIN
"""


async def _copy_streams(
    cur: AsyncCursor[DictRow],
    athlete_id: UUID,
    activity_id: object,
    streams: Sequence[dict[str, object]],
) -> None:
    # Validate before COPY; preserve the single statement and its trigger.
    rows = [_stream_params(athlete_id, activity_id, stream) for stream in streams]
    if rows:
        async with cur.copy(_COPY_STREAM_SQL) as copy:
            for row in rows:
                await copy.write_row(row)
