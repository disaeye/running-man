"""Backfill physiological Chinese activity names and missing GPS polylines.

Revision ID: a1b2c3d4e5f7
Revises: ff3d4e5f6a7b
Create Date: 2026-12-31 18:10:00.000000
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from datetime import timedelta

import sqlalchemy as sa
from alembic import op

from domain.run_classification.runner_naming import build_run_profile
from infrastructure.polyline_encoder import encode_polyline

revision: str = "a1b2c3d4e5f7"
down_revision: str | Sequence[str] | None = "ff3d4e5f6a7b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_MAX_POLYLINE_POINTS = 255


def _backfill_names(conn: sa.Connection) -> None:
    rows = conn.execute(
        sa.text(
            """
            SELECT a.athlete_id, a.activity_id, a.start_time, a.sport, a.name,
                   a.distance_m, a.duration_s, a.avg_speed, a.avg_hr,
                   a.elevation_gain_m, a.is_race, a.raw_data,
                   intensity.value AS intensity_factor,
                   tss.value AS tss,
                   ath_t.threshold_pace AS athlete_threshold_pace,
                   ath_t.lthr AS athlete_lthr,
                   ath_t.hr_max AS athlete_hr_max,
                   sc.classification AS session_classification
            FROM activity_summary AS a
            LEFT JOIN LATERAL (
                SELECT threshold_pace, lthr, hr_max
                FROM athlete_thresholds
                WHERE athlete_id = a.athlete_id
                ORDER BY effective_from DESC
                LIMIT 1
            ) AS ath_t ON TRUE
            LEFT JOIN session_classifications AS sc
              ON sc.athlete_id = a.athlete_id AND sc.activity_id = a.activity_id
            LEFT JOIN current_activity_facts AS intensity
              ON intensity.athlete_id = a.athlete_id
             AND intensity.subject_key = a.activity_id
             AND intensity.metric_key = 'intensity_factor'
            LEFT JOIN current_activity_facts AS tss
              ON tss.athlete_id = a.athlete_id
             AND tss.subject_key = a.activity_id
             AND tss.metric_key = 'tss'
            WHERE a.deleted_at IS NULL
            """
        )
    ).mappings().all()

    updates: list[dict[str, object]] = []
    for r in rows:
        row_dict = dict(r)
        tp = row_dict.get("athlete_threshold_pace")
        lthr = row_dict.get("athlete_lthr")
        hr_max = row_dict.get("athlete_hr_max")
        profile = build_run_profile(
            row_dict,
            classification_raw=row_dict.get("session_classification"),
            threshold_pace=float(tp) if isinstance(tp, int | float) else None,
            lthr=float(lthr) if isinstance(lthr, int | float) else None,
            hr_max=float(hr_max) if isinstance(hr_max, int | float) else None,
        )
        new_title = str(profile["display_title"])
        if new_title and new_title != row_dict.get("name"):
            updates.append(
                {
                    "athlete_id": row_dict["athlete_id"],
                    "activity_id": row_dict["activity_id"],
                    "name": new_title,
                }
            )

    if updates:
        conn.execute(
            sa.text(
                """
                UPDATE activity_summary
                SET name = :name
                WHERE athlete_id = :athlete_id AND activity_id = :activity_id
                """
            ),
            updates,
        )


def _backfill_polylines(conn: sa.Connection) -> None:
    missing = conn.execute(
        sa.text(
            """
            SELECT athlete_id, activity_id, start_time
            FROM activity_summary
            WHERE deleted_at IS NULL
              AND (summary_polyline IS NULL OR summary_polyline = '')
              AND start_time IS NOT NULL
            """
        )
    ).mappings().all()

    if not missing:
        return

    by_athlete: dict[object, list[dict[str, object]]] = defaultdict(list)
    for row in missing:
        by_athlete[row["athlete_id"]].append(dict(row))

    updates: list[dict[str, object]] = []
    for athlete_id, items in by_athlete.items():
        starts = [item["start_time"] for item in items if item.get("start_time") is not None]
        if not starts:
            continue
        act_ids = [str(item["activity_id"]) for item in items]
        min_start = min(starts)
        max_end = max(starts) + timedelta(hours=24)
        pts = conn.execute(
            sa.text(
                """
                SELECT DISTINCT ON (activity_id, sample_time) activity_id, lat, lon
                FROM activity_streams
                WHERE athlete_id = :athlete_id
                  AND activity_id = ANY(:act_ids)
                  AND sample_time >= :min_start
                  AND sample_time <= :max_end
                  AND lat BETWEEN -90 AND 90
                  AND lon BETWEEN -180 AND 180
                  AND (abs(lat) > 0.0001 OR abs(lon) > 0.0001)
                ORDER BY activity_id, sample_time, metric_type
                """
            ),
            {
                "athlete_id": athlete_id,
                "act_ids": act_ids,
                "min_start": min_start,
                "max_end": max_end,
            },
        ).mappings().all()

        routes: dict[str, list[tuple[float, float]]] = defaultdict(list)
        for p in pts:
            aid = str(p["activity_id"])
            coord = (float(p["lat"]), float(p["lon"]))
            if not routes[aid] or abs(routes[aid][-1][0] - coord[0]) > 1e-6 or abs(routes[aid][-1][1] - coord[1]) > 1e-6:
                routes[aid].append(coord)

        for aid, coords in routes.items():
            if len(set(coords)) < 2:
                continue
            if len(coords) > _MAX_POLYLINE_POINTS:
                step = (len(coords) - 1) / (_MAX_POLYLINE_POINTS - 1)
                coords = [coords[round(i * step)] for i in range(_MAX_POLYLINE_POINTS)]
            poly = encode_polyline(coords)
            if poly:
                updates.append(
                    {
                        "athlete_id": athlete_id,
                        "activity_id": aid,
                        "summary_polyline": poly,
                    }
                )

    if updates:
        conn.execute(
            sa.text(
                """
                UPDATE activity_summary
                SET summary_polyline = :summary_polyline,
                    has_gps = TRUE
                WHERE athlete_id = :athlete_id AND activity_id = :activity_id
                """
            ),
            updates,
        )


def upgrade() -> None:
    conn = op.get_bind()
    _backfill_names(conn)
    _backfill_polylines(conn)


def downgrade() -> None:
    # Irreversible data backfill (original raw platform names remain in raw_data->>'name').
    pass
