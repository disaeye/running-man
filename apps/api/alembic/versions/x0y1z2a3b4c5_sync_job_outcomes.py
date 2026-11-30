"""A sync job ends in one of four states and belongs to one connection.

``success`` used to be written whenever the phases returned, even when some
activities had failed, so "success" hid a partial import. ``partial`` now says
that the job completed with item-level failures.

``user_integrations.connection_generation`` counts the connects. A job records
the generation it was created under, so a job from a previous connection stops
at its next boundary and never writes the status of the connection that
replaced it.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "x0y1z2a3b4c5"
down_revision: str | Sequence[str] | None = "w9x0y1z2a3b4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UPGRADE = """
ALTER TABLE integration_sync_jobs DROP CONSTRAINT IF EXISTS ck_integration_sync_jobs_status;
ALTER TABLE integration_sync_jobs
    ADD CONSTRAINT ck_integration_sync_jobs_status
    CHECK (status IN ('queued', 'running', 'success', 'partial', 'failed', 'cancelled'));
ALTER TABLE integration_sync_jobs ADD COLUMN IF NOT EXISTS connection_generation INTEGER;

ALTER TABLE user_integrations DROP CONSTRAINT IF EXISTS ck_user_integrations_last_sync_status;
ALTER TABLE user_integrations
    ADD CONSTRAINT ck_user_integrations_last_sync_status
    CHECK (
        last_sync_status IS NULL
        OR last_sync_status IN ('running', 'success', 'partial', 'failed', 'skipped', 'cancelled')
    );
ALTER TABLE user_integrations
    ADD COLUMN IF NOT EXISTS connection_generation INTEGER NOT NULL DEFAULT 0;
"""

# The old schema cannot say "partial", so a downgrade reports it as a failure
# rather than claiming the import succeeded.
_DOWNGRADE = """
UPDATE integration_sync_jobs SET status = 'failed' WHERE status = 'partial';
UPDATE user_integrations SET last_sync_status = 'failed' WHERE last_sync_status = 'partial';

ALTER TABLE user_integrations DROP COLUMN IF EXISTS connection_generation;
ALTER TABLE user_integrations DROP CONSTRAINT IF EXISTS ck_user_integrations_last_sync_status;
ALTER TABLE user_integrations
    ADD CONSTRAINT ck_user_integrations_last_sync_status
    CHECK (
        last_sync_status IS NULL
        OR last_sync_status IN ('running', 'success', 'failed', 'skipped', 'cancelled')
    );

ALTER TABLE integration_sync_jobs DROP COLUMN IF EXISTS connection_generation;
ALTER TABLE integration_sync_jobs DROP CONSTRAINT IF EXISTS ck_integration_sync_jobs_status;
ALTER TABLE integration_sync_jobs
    ADD CONSTRAINT ck_integration_sync_jobs_status
    CHECK (status IN ('queued', 'running', 'success', 'failed', 'cancelled'));
"""


def upgrade() -> None:
    op.execute(_UPGRADE)


def downgrade() -> None:
    op.execute(_DOWNGRADE)
