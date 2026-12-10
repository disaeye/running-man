"""Add athlete plan_version, authoritative HITL resolutions, and RPE operation idempotency.

Revision ID: bb9a8f7e6d5c
Revises: aa8f7e6d5c4b
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "bb9a8f7e6d5c"
down_revision: str | Sequence[str] | None = "aa8f7e6d5c4b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE athletes ADD COLUMN plan_version BIGINT NOT NULL DEFAULT 0")
    op.execute(
        """
        CREATE TABLE plan_draft_resolutions (
            resolution_id UUID PRIMARY KEY,
            athlete_id UUID NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
            draft_id UUID NOT NULL,
            goal_id UUID NOT NULL,
            payload_sha256 TEXT NOT NULL,
            commit_deadline TIMESTAMPTZ NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('applied', 'not_applied')),
            reason_code TEXT NULL,
            revision_id UUID NULL REFERENCES plan_revisions(revision_id) ON DELETE SET NULL,
            receipt_json JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_plan_draft_resolutions_athlete_draft UNIQUE (athlete_id, draft_id)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE agent_rpe_operations (
            operation_id UUID PRIMARY KEY,
            athlete_id UUID NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
            activity_id TEXT NOT NULL,
            rpe SMALLINT NULL CHECK (rpe IS NULL OR rpe BETWEEN 1 AND 10),
            source TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX idx_agent_rpe_operations_athlete "
        "ON agent_rpe_operations (athlete_id, created_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_agent_rpe_operations_athlete")
    op.execute("DROP TABLE IF EXISTS agent_rpe_operations")
    op.execute("DROP TABLE IF EXISTS plan_draft_resolutions")
    op.execute("ALTER TABLE athletes DROP COLUMN IF EXISTS plan_version")
