"""Retire training phases instead of deleting them.

A phase is referenced by the milestones that were checked against it. The
generator used to delete the future phases of a goal and re-insert new ones,
which broke as soon as a milestone pointed at a phase: the delete hit the
foreign key and the whole regeneration failed.

Phases are now retired: they keep their row, their dates and their
references, and carry the moment they stopped being part of the plan. The
plan reads the phases that are still in force; the milestone check reads the
phases that are still in force, so a retired phase stops producing automatic
achievements without losing the record of what it planned.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "t6u7v8w9x0y1"
down_revision: str | Sequence[str] | None = "s5t6u7v8w9x0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UPGRADE_SQL = """
ALTER TABLE training_phases
    ADD COLUMN IF NOT EXISTS retired_at TIMESTAMPTZ;

-- 计划读在役阶段；里程碑核验也只看在役阶段。
CREATE INDEX IF NOT EXISTS idx_training_phases_active
    ON training_phases (athlete_id, goal_id, start_date)
    WHERE retired_at IS NULL;
"""

_DOWNGRADE_SQL = """
DROP INDEX IF EXISTS idx_training_phases_active;

ALTER TABLE training_phases
    DROP COLUMN IF EXISTS retired_at;
"""


def upgrade() -> None:
    op.execute(_UPGRADE_SQL)


def downgrade() -> None:
    op.execute(_DOWNGRADE_SQL)
