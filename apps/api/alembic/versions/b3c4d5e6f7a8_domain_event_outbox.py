"""The outbox: domain events written in the same transaction as the change they describe.

The data service is the source of truth for training facts; the agent service
reacts to them. Rather than call the agent inline (where a slow or down agent
would slow or break a sync), a change writes one row here and a dispatcher
hands pending rows to the agent later, at least once, with backoff.

``athlete_id`` cascades with the account so a deletion leaves nothing behind.
The ``account_deleted`` event itself is written *after* the delete, so it
carries the id in ``subject_id`` only and is removed once delivered — it must
not outlive the purge it asks for.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "b3c4d5e6f7a8"
down_revision: str | Sequence[str] | None = "a2b3c4d5e6f7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CREATE = """
CREATE TABLE domain_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    athlete_id UUID REFERENCES athletes(id) ON DELETE CASCADE,
    subject_id UUID NOT NULL,
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    data_class TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered_at TIMESTAMPTZ,
    CONSTRAINT ck_domain_events_status
        CHECK (status IN ('pending', 'delivered', 'failed')),
    CONSTRAINT ck_domain_events_data_class
        CHECK (data_class IN ('public_knowledge', 'athlete_fact', 'athlete_wellness', 'preference'))
);
CREATE INDEX idx_domain_events_pending
    ON domain_events (next_attempt_at) WHERE status = 'pending';
CREATE INDEX idx_domain_events_subject ON domain_events (subject_id, created_at DESC);
"""


def upgrade() -> None:
    op.execute(_CREATE)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS domain_events")
