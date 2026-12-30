"""Add Health Connect sleep timeline columns and per-domain data source preferences.

Revision ID: ff3d4e5f6a7b
Revises: ee2c3d4e5f6a
Create Date: 2026-12-30 15:00:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP

from alembic import op

revision: str = "ff3d4e5f6a7b"
down_revision: str | Sequence[str] | None = "ee2c3d4e5f6a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("health_wellness", sa.Column("sleep_start", TIMESTAMP(timezone=True), nullable=True))
    op.add_column("health_wellness", sa.Column("sleep_end", TIMESTAMP(timezone=True), nullable=True))
    op.add_column("health_wellness", sa.Column("sleep_stages", JSONB(), nullable=True))
    op.add_column("health_wellness", sa.Column("sleep_source", sa.String(length=32), nullable=True))
    op.add_column("health_wellness", sa.Column("recovery_source", sa.String(length=32), nullable=True))
    op.add_column("health_wellness", sa.Column("body_source", sa.String(length=32), nullable=True))
    op.add_column(
        "athletes",
        sa.Column(
            "data_source_preferences",
            JSONB(),
            nullable=True,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )


def downgrade() -> None:
    op.drop_column("athletes", "data_source_preferences")
    op.drop_column("health_wellness", "body_source")
    op.drop_column("health_wellness", "recovery_source")
    op.drop_column("health_wellness", "sleep_source")
    op.drop_column("health_wellness", "sleep_stages")
    op.drop_column("health_wellness", "sleep_end")
    op.drop_column("health_wellness", "sleep_start")
