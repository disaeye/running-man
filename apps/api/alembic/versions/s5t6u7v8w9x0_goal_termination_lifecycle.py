"""goal termination columns and calendar delete provenance

Revision ID: s5t6u7v8w9x0
Revises: r4s5t6u7v8w9
Create Date: 2026-11-29
"""

from collections.abc import Sequence

from alembic import op

revision: str = "s5t6u7v8w9x0"
down_revision: str | Sequence[str] | None = "r4s5t6u7v8w9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 目标终止的两条时间线分开记录：
#   terminated_at —— 目标不再有效（放弃、达成或删除），计划随之停止；
#   deleted_at    —— 目标从列表移除，但历史保留。
# 两者可以同时存在（删除一个已放弃的目标），也各自可为空。
_UPGRADE_SQL = """
ALTER TABLE goals
    ADD COLUMN IF NOT EXISTS terminated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 课表的删除来源：用户主动删除、系统被新计划替换、目标终止。
-- 没有来源的历史行按 'system' 处理，重生成时不会被静默复活。
ALTER TABLE training_calendar
    ADD COLUMN IF NOT EXISTS deleted_by TEXT;

UPDATE training_calendar
SET deleted_by = 'system'
WHERE status = 'deleted' AND deleted_by IS NULL;

ALTER TABLE training_calendar
    DROP CONSTRAINT IF EXISTS ck_training_calendar_status;
ALTER TABLE training_calendar
    ADD CONSTRAINT ck_training_calendar_status
        CHECK (status IN ('planned', 'completed', 'skipped', 'cancelled', 'deleted')) NOT VALID;

ALTER TABLE training_calendar
    DROP CONSTRAINT IF EXISTS ck_training_calendar_deleted_by;
ALTER TABLE training_calendar
    ADD CONSTRAINT ck_training_calendar_deleted_by
        CHECK (
            deleted_by IS NULL
            OR deleted_by IN ('user', 'system', 'goal_terminated')
        ) NOT VALID;

ALTER TABLE plan_adjustments
    DROP CONSTRAINT IF EXISTS ck_plan_adjustments_status;
ALTER TABLE plan_adjustments
    ADD CONSTRAINT ck_plan_adjustments_status
        CHECK (status IN ('pending', 'applied', 'reverted', 'cancelled')) NOT VALID;

-- 目标是否仍然有效：只有 active 且未删除的目标还能产生有效计划。
CREATE INDEX IF NOT EXISTS idx_goals_effective
    ON goals (athlete_id)
    WHERE status = 'active' AND deleted_at IS NULL;

-- 按目标找课表：撤课与有效判定都按目标过滤。
CREATE INDEX IF NOT EXISTS idx_training_calendar_goal
    ON training_calendar (athlete_id, plan_goal_id)
    WHERE plan_goal_id IS NOT NULL;
"""

_DOWNGRADE_SQL = """
DROP INDEX IF EXISTS idx_training_calendar_goal;
DROP INDEX IF EXISTS idx_goals_effective;

ALTER TABLE plan_adjustments
    DROP CONSTRAINT IF EXISTS ck_plan_adjustments_status;
ALTER TABLE plan_adjustments
    ADD CONSTRAINT ck_plan_adjustments_status
        CHECK (status IN ('pending', 'applied', 'reverted'));

ALTER TABLE training_calendar
    DROP CONSTRAINT IF EXISTS ck_training_calendar_deleted_by;
ALTER TABLE training_calendar
    DROP COLUMN IF EXISTS deleted_by;

ALTER TABLE training_calendar
    DROP CONSTRAINT IF EXISTS ck_training_calendar_status;
ALTER TABLE training_calendar
    ADD CONSTRAINT ck_training_calendar_status
        CHECK (status IN ('planned', 'completed', 'skipped', 'deleted')) NOT VALID;

UPDATE training_calendar
SET status = 'skipped'
WHERE status = 'cancelled';

ALTER TABLE goals
    DROP COLUMN IF EXISTS deleted_at,
    DROP COLUMN IF EXISTS terminated_at;
"""


def upgrade() -> None:
    op.execute(_UPGRADE_SQL)


def downgrade() -> None:
    op.execute(_DOWNGRADE_SQL)
