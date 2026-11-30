"""Keep the athlete's own weight and soreness apart from the provider's.

``health_wellness`` held one ``weight`` and one ``soreness`` column, and both
the provider sync and the athlete's own entries wrote to them. A sync would
overwrite a weight the athlete had typed in, and clearing the provider's data
deleted those entries along with the synced rows.

The provider keeps writing ``weight`` and ``soreness``. The athlete's own
values go to ``weight_manual`` and ``soreness_manual``, and every read takes
the athlete's value first. Clearing the provider now leaves the athlete's
columns alone.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
from infrastructure.db.migration_sql.fact_partition_bounds_sql import (
    DAILY_FACTS_WITH_BOUNDS,
    DAILY_FACTS_WITHOUT_BOUNDS,
)

revision: str = "w9x0y1z2a3b4"
down_revision: str | Sequence[str] | None = "v8w9x0y1z2a3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OWN_COLUMNS = """
ALTER TABLE health_wellness
    ADD COLUMN IF NOT EXISTS weight_manual DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS soreness_manual SMALLINT
"""


def _effective(sql: str) -> str:
    return sql.replace("h.weight)", "COALESCE(h.weight_manual, h.weight))").replace(
        "h.soreness::double precision)",
        "COALESCE(h.soreness_manual, h.soreness)::double precision)",
    )


def upgrade() -> None:
    op.execute(_OWN_COLUMNS)
    op.execute(_effective(DAILY_FACTS_WITH_BOUNDS))


def downgrade() -> None:
    op.execute(DAILY_FACTS_WITHOUT_BOUNDS)
    op.execute("ALTER TABLE health_wellness DROP COLUMN IF EXISTS soreness_manual")
    op.execute("ALTER TABLE health_wellness DROP COLUMN IF EXISTS weight_manual")
