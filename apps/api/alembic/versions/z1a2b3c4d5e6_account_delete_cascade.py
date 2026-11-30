"""Deleting an account must not be blocked by the rows it owns.

``workout_templates`` and ``zone_overrides`` referenced ``athletes`` without
``ON DELETE CASCADE`` while every other owned table cascaded. The account
deletion use case therefore failed on a foreign key as soon as the athlete had
a template or a zone override.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "z1a2b3c4d5e6"
down_revision: str | Sequence[str] | None = "y1z2a3b4c5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _constraints(on_delete: str) -> str:
    return f"""
ALTER TABLE workout_templates DROP CONSTRAINT IF EXISTS workout_templates_athlete_id_fkey;
ALTER TABLE workout_templates ADD CONSTRAINT workout_templates_athlete_id_fkey
    FOREIGN KEY (athlete_id) REFERENCES athletes(id) {on_delete};
ALTER TABLE zone_overrides DROP CONSTRAINT IF EXISTS zone_overrides_athlete_id_fkey;
ALTER TABLE zone_overrides ADD CONSTRAINT zone_overrides_athlete_id_fkey
    FOREIGN KEY (athlete_id) REFERENCES athletes(id) {on_delete};
"""


def upgrade() -> None:
    op.execute(_constraints("ON DELETE CASCADE"))


def downgrade() -> None:
    op.execute(_constraints(""))
