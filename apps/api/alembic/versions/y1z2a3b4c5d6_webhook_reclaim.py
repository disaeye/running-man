"""A webhook delivery stays claimable until it has been handled.

``webhook_events`` only recorded that a key had been seen. A delivery whose
handling failed, or that arrived while a sync was already running, was
consumed all the same: the next delivery of the same key was deduplicated
away, and the activity was never picked up until the next scheduled sync.

The row now carries the delivery itself and a ``pending`` / ``done`` state.
Only a handled delivery becomes ``done``; every other one is claimed again by
the next delivery for the same athlete.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "y1z2a3b4c5d6"
down_revision: str | Sequence[str] | None = "x0y1z2a3b4c5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UPGRADE = """
ALTER TABLE webhook_events
    ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ;
ALTER TABLE webhook_events DROP CONSTRAINT IF EXISTS ck_webhook_events_status;
ALTER TABLE webhook_events
    ADD CONSTRAINT ck_webhook_events_status CHECK (status IN ('pending', 'done'));
CREATE INDEX IF NOT EXISTS idx_webhook_events_pending
    ON webhook_events (athlete_id, received_at)
    WHERE status = 'pending';
"""

_DOWNGRADE = """
DROP INDEX IF EXISTS idx_webhook_events_pending;
ALTER TABLE webhook_events DROP CONSTRAINT IF EXISTS ck_webhook_events_status;
ALTER TABLE webhook_events
    DROP COLUMN IF EXISTS handled_at,
    DROP COLUMN IF EXISTS status,
    DROP COLUMN IF EXISTS payload;
"""


def upgrade() -> None:
    op.execute(_UPGRADE)


def downgrade() -> None:
    op.execute(_DOWNGRADE)
