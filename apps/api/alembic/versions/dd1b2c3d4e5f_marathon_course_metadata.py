"""Add official marathon course metadata: elevation, elevation gain, profile, summary, cutoff.

Revision ID: dd1b2c3d4e5f
Revises: cc0a9b8c7d6e
Create Date: 2026-12-29 17:30:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "dd1b2c3d4e5f"
down_revision: str | Sequence[str] | None = "cc0a9b8c7d6e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("marathon_events", sa.Column("elevation_m", sa.Integer(), nullable=True))
    op.add_column("marathon_events", sa.Column("elevation_gain_m", sa.Integer(), nullable=True))
    op.add_column("marathon_events", sa.Column("course_profile", sa.Text(), nullable=True))
    op.add_column("marathon_events", sa.Column("course_summary", sa.Text(), nullable=True))
    op.add_column("marathon_events", sa.Column("cutoff_hours", sa.Numeric(4, 1), nullable=True))


def downgrade() -> None:
    op.drop_column("marathon_events", "cutoff_hours")
    op.drop_column("marathon_events", "course_summary")
    op.drop_column("marathon_events", "course_profile")
    op.drop_column("marathon_events", "elevation_gain_m")
    op.drop_column("marathon_events", "elevation_m")
