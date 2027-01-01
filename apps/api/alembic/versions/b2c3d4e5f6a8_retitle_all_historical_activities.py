"""Retitle all historical activities across every sport using physiological & Chinese naming.

Revision ID: b2c3d4e5f6a8
Revises: a1b2c3d4e5f7
Create Date: 2027-01-02 01:55:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from domain.run_classification.runner_naming import build_run_profile

revision: str = "b2c3d4e5f6a8"
down_revision: str | Sequence[str] | None = "a1b2c3d4e5f7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    conn = op.get_bind()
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


def downgrade() -> None:
    pass
