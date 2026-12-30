"""Add sleep stage columns, Health Sync wellness metrics, and custom_fields JSONB to health_wellness.

Revision ID: ee2c3d4e5f6a
Revises: dd1b2c3d4e5f
Create Date: 2026-12-30 11:25:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision: str = "ee2c3d4e5f6a"
down_revision: str | Sequence[str] | None = "dd1b2c3d4e5f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("health_wellness", sa.Column("deep_sleep_s", sa.Integer(), nullable=True))
    op.add_column("health_wellness", sa.Column("rem_sleep_s", sa.Integer(), nullable=True))
    op.add_column("health_wellness", sa.Column("light_sleep_s", sa.Integer(), nullable=True))
    op.add_column("health_wellness", sa.Column("awake_sleep_s", sa.Integer(), nullable=True))
    op.add_column("health_wellness", sa.Column("skin_temp_deviation", sa.Double(), nullable=True))
    op.add_column("health_wellness", sa.Column("active_kcal", sa.Integer(), nullable=True))
    op.add_column("health_wellness", sa.Column("resting_kcal", sa.Integer(), nullable=True))
    op.add_column("health_wellness", sa.Column("floors_climbed", sa.SmallInteger(), nullable=True))
    op.add_column("health_wellness", sa.Column("custom_fields", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("health_wellness", "custom_fields")
    op.drop_column("health_wellness", "floors_climbed")
    op.drop_column("health_wellness", "resting_kcal")
    op.drop_column("health_wellness", "active_kcal")
    op.drop_column("health_wellness", "skin_temp_deviation")
    op.drop_column("health_wellness", "awake_sleep_s")
    op.drop_column("health_wellness", "light_sleep_s")
    op.drop_column("health_wellness", "rem_sleep_s")
    op.drop_column("health_wellness", "deep_sleep_s")
