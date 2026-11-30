"""Register what a raw change invalidates, in the same transaction as the change.

Every derived number is computed from the athlete's raw record, so a change
to that record says which derived numbers can no longer be trusted. The old
design had no place to write that down: a change committed its raw rows, and
a separate request asked for a recompute. If the process died between the
two, the raw data was already changed and the derived numbers were never
brought back in line.

This table is that missing note. It is written inside the transaction of the
change, so either both land or neither does:

* a rolled-back change leaves no dirty range, and
* a committed change always leaves one.

A range is a scope plus a window of the athlete's local days. A null bound
means "unbounded": the change reaches every day before (or after) it. The
scopes are the vocabulary in ``domain.derived_scopes``.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "u7v8w9x0y1z2"
down_revision: str | Sequence[str] | None = "t6u7v8w9x0y1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UPGRADE_SQL = """
CREATE TABLE IF NOT EXISTS derived_dirty_ranges (
    dirty_id BIGSERIAL PRIMARY KEY,
    athlete_id UUID NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
    scope TEXT NOT NULL,
    day_from DATE,
    day_to DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_derived_dirty_scope CHECK (
        scope IN (
            'activity_load', 'physiology', 'classification',
            'goal_progress', 'plan_adjustment'
        )
    ),
    CONSTRAINT ck_derived_dirty_range CHECK (
        day_from IS NULL OR day_to IS NULL OR day_from <= day_to
    )
);

CREATE INDEX IF NOT EXISTS idx_derived_dirty_athlete
    ON derived_dirty_ranges (athlete_id, scope);

-- 一个范围只登记一次：同一事务里反复标记同一段区间没有意义。
CREATE UNIQUE INDEX IF NOT EXISTS uq_derived_dirty_range
    ON derived_dirty_ranges (athlete_id, scope, day_from, day_to)
    WHERE day_from IS NOT NULL AND day_to IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_derived_dirty_unbounded
    ON derived_dirty_ranges (athlete_id, scope)
    WHERE day_from IS NULL OR day_to IS NULL;
"""

_DOWNGRADE_SQL = """
DROP TABLE IF EXISTS derived_dirty_ranges;
"""


def upgrade() -> None:
    op.execute(_UPGRADE_SQL)


def downgrade() -> None:
    op.execute(_DOWNGRADE_SQL)
