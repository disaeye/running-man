from collections import defaultdict
from datetime import date
from uuid import UUID

from psycopg import AsyncCursor
from psycopg.rows import DictRow

from domain.time.partition_bounds import coarse_utc_bounds_for_activities
from domain.run_classification.runner_naming import build_run_profile
from infrastructure.db.pool import ConnectionContext, get_pool
from infrastructure.polyline_encoder import encode_polyline


def _connect() -> ConnectionContext:
    return get_pool().connection()


_MIN_ROUTE_POINTS = 2
_ROUTE_SAMPLES_SQL = """
WITH points AS (
    SELECT DISTINCT ON (activity_id, sample_time) activity_id, sample_time, lat, lon
    FROM activity_streams
    WHERE athlete_id = %s AND activity_id = ANY(%s)
      AND sample_time >= %s AND sample_time < %s
      AND lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180
      AND (abs(lat) > 0.0001 OR abs(lon) > 0.0001)
    ORDER BY activity_id, sample_time, metric_type
), ranked AS (
    SELECT *, row_number() OVER (PARTITION BY activity_id ORDER BY sample_time) AS n,
           count(*) OVER (PARTITION BY activity_id) AS total
    FROM points
)
SELECT activity_id, lat, lon FROM ranked
WHERE (n - 1) %% greatest(1, (total + 254) / 255) = 0 OR n = total
ORDER BY activity_id, n
"""


async def _fill_routes_from_streams(
    cur: AsyncCursor[DictRow], athlete_id: UUID, rows: list[dict[str, object]],
) -> None:
    # Do not gate on has_gps: FIT streams synced after summary ingestion may carry
    # lat/lon even when raw_data lacked a top-level 'latlng' key.
    missing = [row for row in rows if not row.get("summary_polyline") and row.get("start_time")]
    if not missing:
        return
    keys = [str(row["activity_id"]) for row in missing]
    bounds = coarse_utc_bounds_for_activities(missing)
    await cur.execute(_ROUTE_SAMPLES_SQL, (athlete_id, keys, *bounds))
    routes: defaultdict[str, list[tuple[float, float]]] = defaultdict(list)
    for point in await cur.fetchall():
        routes[point["activity_id"]].append((point["lat"], point["lon"]))
    for row in missing:
        points = routes[str(row["activity_id"])]
        if len(set(points)) >= _MIN_ROUTE_POINTS:
            row["summary_polyline"] = encode_polyline(points)
            row["has_gps"] = True



def _attach_run_profile(row: dict[str, object]) -> None:
    cls_raw = row.pop("_session_classification", None)
    tp = row.pop("_athlete_threshold_pace", None)
    lthr = row.pop("_athlete_lthr", None)
    hr_max = row.pop("_athlete_hr_max", None)
    zone_raw = row.pop("_raw_zone_hints", None)
    if zone_raw is not None and "raw_data" not in row:
        temp_row = {**row, "raw_data": zone_raw}
    else:
        temp_row = row
    profile = build_run_profile(
        temp_row,
        classification_raw=cls_raw,
        threshold_pace=float(tp) if isinstance(tp, int | float) else None,
        lthr=float(lthr) if isinstance(lthr, int | float) else None,
        hr_max=float(hr_max) if isinstance(hr_max, int | float) else None,
    )
    row["run_profile"] = profile
    if profile.get("display_title"):
        row["name"] = str(profile["display_title"])


class ActivityReadRepo:
    async def list_by_range(
        self, athlete_id: UUID, start: date, end: date
    ) -> list[dict[str, object]]:
        query = """
        SELECT a.activity_id, a.start_time, a.sport, a.distance_m, a.duration_s,
               a.avg_hr, a.max_hr, a.avg_power, np.value AS np, a.icu_ctl,
               intensity.value AS intensity_factor, tss.value AS tss,
               a.avg_cadence, a.avg_speed, a.elevation_gain_m, a.calories,
               a.external_id, a.source, a.file_type, a.device_name, a.summary_polyline,
               a.name, a.rpe, a.trimp, a.aerobic_te, a.anaerobic_te,
               a.avg_stride_length_m, a.avg_lr_balance_pct, a.is_bookmarked,
               a.is_race, a.weather_source,
               a.has_gps,
               ath_t.threshold_pace AS _athlete_threshold_pace,
               ath_t.lthr AS _athlete_lthr,
               ath_t.hr_max AS _athlete_hr_max,
               sc.classification AS _session_classification,
               jsonb_build_object(
                   'icu_hr_zone_times', a.raw_data -> 'icu_hr_zone_times',
                   'pace_zone_times', a.raw_data -> 'pace_zone_times',
                   'gap_zone_times', a.raw_data -> 'gap_zone_times',
                   'use_gap_zone_times', a.raw_data -> 'use_gap_zone_times',
                   'icu_hr_zones', a.raw_data -> 'icu_hr_zones',
                   'threshold_pace', a.raw_data -> 'threshold_pace'
               ) AS _raw_zone_hints
        FROM activity_summary AS a
        JOIN athletes AS athlete ON athlete.id = a.athlete_id
        LEFT JOIN LATERAL (
            SELECT threshold_pace, lthr, hr_max
            FROM athlete_thresholds
            WHERE athlete_id = a.athlete_id
            ORDER BY effective_from DESC
            LIMIT 1
        ) AS ath_t ON TRUE
        LEFT JOIN session_classifications AS sc
          ON sc.athlete_id = a.athlete_id AND sc.activity_id = a.activity_id
        LEFT JOIN current_activity_facts AS np
          ON np.athlete_id = a.athlete_id AND np.subject_key = a.activity_id
         AND np.metric_key = 'normalized_power'
        LEFT JOIN current_activity_facts AS intensity
          ON intensity.athlete_id = a.athlete_id AND intensity.subject_key = a.activity_id
         AND intensity.metric_key = 'intensity_factor'
        LEFT JOIN current_activity_facts AS tss
          ON tss.athlete_id = a.athlete_id AND tss.subject_key = a.activity_id
         AND tss.metric_key = 'tss'
        WHERE a.athlete_id = %s
          AND a.deleted_at IS NULL
          AND (a.start_time AT TIME ZONE athlete.timezone)::date BETWEEN %s AND %s
        ORDER BY a.start_time DESC
        """
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(query, (athlete_id, start, end))
            rows = [dict(row) for row in await cur.fetchall()]
            await _fill_routes_from_streams(cur, athlete_id, rows)
            for row in rows:
                _attach_run_profile(row)
            return rows

    async def get_by_id(self, athlete_id: UUID, activity_id: str) -> dict[str, object] | None:
        query = """
        SELECT a.activity_id, a.start_time, a.sport, a.distance_m, a.duration_s,
               a.avg_hr, a.max_hr, a.avg_power, np.value AS np, a.icu_ctl,
               intensity.value AS intensity_factor, tss.value AS tss,
               a.avg_cadence, a.avg_speed, a.elevation_gain_m, a.calories,
               a.external_id, a.source, a.file_type, a.device_name, a.has_gps,
               a.has_hr, a.has_power, a.has_cadence, a.raw_data, a.summary_polyline,
               a.name, a.rpe, a.trimp, a.aerobic_te, a.anaerobic_te,
               a.avg_stride_length_m, a.avg_lr_balance_pct, a.is_bookmarked,
               a.is_race, a.weather_source,
               a.weather_avg_temp, a.weather_min_temp, a.weather_max_temp,
               a.weather_feels_like, a.weather_wind_speed, a.weather_wind_gust,
               a.weather_wind_deg, a.weather_headwind_pct, a.weather_tailwind_pct,
               a.weather_clouds_pct, a.weather_max_rain, a.weather_max_snow,
               ath_t.threshold_pace AS _athlete_threshold_pace,
               ath_t.lthr AS _athlete_lthr,
               ath_t.hr_max AS _athlete_hr_max,
               sc.classification AS _session_classification
        FROM activity_summary AS a
        JOIN athletes AS athlete ON athlete.id = a.athlete_id
        LEFT JOIN LATERAL (
            SELECT threshold_pace, lthr, hr_max
            FROM athlete_thresholds
            WHERE athlete_id = a.athlete_id
            ORDER BY effective_from DESC
            LIMIT 1
        ) AS ath_t ON TRUE
        LEFT JOIN session_classifications AS sc
          ON sc.athlete_id = a.athlete_id AND sc.activity_id = a.activity_id
        LEFT JOIN current_activity_facts AS np
          ON np.athlete_id = a.athlete_id AND np.subject_key = a.activity_id
         AND np.metric_key = 'normalized_power'
        LEFT JOIN current_activity_facts AS intensity
          ON intensity.athlete_id = a.athlete_id AND intensity.subject_key = a.activity_id
         AND intensity.metric_key = 'intensity_factor'
        LEFT JOIN current_activity_facts AS tss
          ON tss.athlete_id = a.athlete_id AND tss.subject_key = a.activity_id
         AND tss.metric_key = 'tss'
        WHERE a.athlete_id = %s AND a.activity_id = %s
          AND a.deleted_at IS NULL
        LIMIT 1
        """
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(query, (athlete_id, activity_id))
            row = await cur.fetchone()
            if not row:
                return None
            item = dict(row)
            await _fill_routes_from_streams(cur, athlete_id, [item])
            _attach_run_profile(item)
            return item
