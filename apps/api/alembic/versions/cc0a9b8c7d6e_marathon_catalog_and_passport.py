"""Add marathon catalog tables, periodic sync log, and passport/goal links.

Revision ID: cc0a9b8c7d6e
Revises: bb9a8f7e6d5c
Create Date: 2026-12-28 13:00:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "cc0a9b8c7d6e"
down_revision: str | Sequence[str] | None = "bb9a8f7e6d5c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "marathon_events",
        sa.Column("event_key", sa.Text(), primary_key=True),
        sa.Column("name_zh", sa.Text(), nullable=False),
        sa.Column("name_en", sa.Text(), nullable=True),
        sa.Column("country_code", sa.String(length=4), nullable=False),
        sa.Column("country_zh", sa.Text(), nullable=False),
        sa.Column("province_zh", sa.Text(), nullable=True),
        sa.Column("city_zh", sa.Text(), nullable=False),
        sa.Column("lat", sa.Double(), nullable=True),
        sa.Column("lng", sa.Double(), nullable=True),
        sa.Column(
            "certifications",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "series",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "distances",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"marathon\"]'::jsonb"),
        ),
        sa.Column("typical_month", sa.SmallInteger(), nullable=True),
        sa.Column("official_url", sa.Text(), nullable=True),
        sa.Column("source", sa.Text(), nullable=False, server_default=sa.text("'builtin_seed'")),
        sa.Column(
            "synced_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "typical_month IS NULL OR (typical_month >= 1 AND typical_month <= 12)",
            name="ck_marathon_events_typical_month",
        ),
    )

    op.create_table(
        "marathon_editions",
        sa.Column(
            "edition_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "event_key",
            sa.Text(),
            sa.ForeignKey("marathon_events.event_key", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("year", sa.SmallInteger(), nullable=False),
        sa.Column("race_date", sa.Date(), nullable=True),
        sa.Column(
            "date_status",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'tentative'"),
        ),
        sa.Column(
            "distances",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"marathon\"]'::jsonb"),
        ),
        sa.Column("registration_url", sa.Text(), nullable=True),
        sa.Column("source", sa.Text(), nullable=False, server_default=sa.text("'builtin_seed'")),
        sa.Column(
            "synced_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "created_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("event_key", "year", name="uq_marathon_editions_event_year"),
        sa.CheckConstraint(
            "date_status IN ('confirmed', 'tentative', 'completed', 'cancelled')",
            name="ck_marathon_editions_date_status",
        ),
    )
    op.create_index("idx_marathon_editions_race_date", "marathon_editions", ["race_date"])

    op.create_table(
        "marathon_catalog_sync_runs",
        sa.Column(
            "run_id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("events_upserted", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("editions_upserted", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "started_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("finished_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('succeeded', 'failed')",
            name="ck_marathon_sync_runs_status",
        ),
    )

    op.add_column("goals", sa.Column("marathon_event_key", sa.Text(), nullable=True))
    op.add_column(
        "goals",
        sa.Column("marathon_edition_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_goals_marathon_event",
        "goals",
        "marathon_events",
        ["marathon_event_key"],
        ["event_key"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_goals_marathon_edition",
        "goals",
        "marathon_editions",
        ["marathon_edition_id"],
        ["edition_id"],
        ondelete="SET NULL",
    )

    op.add_column("race_results", sa.Column("marathon_event_key", sa.Text(), nullable=True))
    op.add_column(
        "race_results",
        sa.Column("marathon_edition_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column("race_results", sa.Column("bib_number", sa.Text(), nullable=True))
    op.add_column("race_results", sa.Column("gun_time_s", sa.Integer(), nullable=True))
    op.add_column("race_results", sa.Column("notes", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_race_results_marathon_event",
        "race_results",
        "marathon_events",
        ["marathon_event_key"],
        ["event_key"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_race_results_marathon_edition",
        "race_results",
        "marathon_editions",
        ["marathon_edition_id"],
        ["edition_id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_race_results_marathon_edition", "race_results", type_="foreignkey")
    op.drop_constraint("fk_race_results_marathon_event", "race_results", type_="foreignkey")
    op.drop_column("race_results", "notes")
    op.drop_column("race_results", "gun_time_s")
    op.drop_column("race_results", "bib_number")
    op.drop_column("race_results", "marathon_edition_id")
    op.drop_column("race_results", "marathon_event_key")

    op.drop_constraint("fk_goals_marathon_edition", "goals", type_="foreignkey")
    op.drop_constraint("fk_goals_marathon_event", "goals", type_="foreignkey")
    op.drop_column("goals", "marathon_edition_id")
    op.drop_column("goals", "marathon_event_key")

    op.drop_table("marathon_catalog_sync_runs")
    op.drop_index("idx_marathon_editions_race_date", table_name="marathon_editions")
    op.drop_table("marathon_editions")
    op.drop_table("marathon_events")
