"""Agent-confirmed plan changes need a source of their own and an idempotency key.

The agent proposes drafts and the athlete confirms them; the data service
commits on confirmation. Three things make that safe:

* ``training_calendar.plan_source`` learns ``'agent'`` so a session the agent
  added on the athlete's behalf is distinguishable from generator, manual and
  Intervals.icu rows. The generator only replaces its own ``'generator'``
  rows, so agent-added sessions survive a regeneration like manual edits do.
* ``plan_revisions.agent_draft_id`` is unique: committing the same draft twice
  returns the first revision instead of writing the plan a second time.
* ``plan_adjustments.agent_draft_id`` ties a single-session proposal the agent
  made to the draft the athlete approved, so the Today banner and the agent
  card point at one record.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "a2b3c4d5e6f7"
down_revision: str | Sequence[str] | None = "z1a2b3c4d5e6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SOURCES: str = "'generator', 'intervals_icu', 'manual', 'agent'"


def _plan_source_check(sources: str) -> str:
    return (
        "ALTER TABLE training_calendar DROP CONSTRAINT IF EXISTS ck_training_calendar_plan_source;\n"
        "ALTER TABLE training_calendar ADD CONSTRAINT ck_training_calendar_plan_source\n"
        f"    CHECK (plan_source IS NULL OR plan_source IN ({sources}));"
    )


def upgrade() -> None:
    op.execute(_plan_source_check(_SOURCES))
    op.execute("ALTER TABLE plan_revisions ADD COLUMN agent_draft_id UUID NULL")
    op.execute(
        "ALTER TABLE plan_revisions ADD CONSTRAINT uq_plan_revisions_agent_draft_id "
        "UNIQUE (agent_draft_id)"
    )
    op.execute("ALTER TABLE plan_adjustments ADD COLUMN agent_draft_id UUID NULL")
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_plan_adjustments_agent_draft_id "
        "ON plan_adjustments (agent_draft_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_plan_adjustments_agent_draft_id")
    op.execute("ALTER TABLE plan_adjustments DROP COLUMN IF EXISTS agent_draft_id")
    op.execute("ALTER TABLE plan_revisions DROP CONSTRAINT IF EXISTS uq_plan_revisions_agent_draft_id")
    op.execute("ALTER TABLE plan_revisions DROP COLUMN IF EXISTS agent_draft_id")
    op.execute(_plan_source_check("'generator', 'intervals_icu', 'manual'"))
