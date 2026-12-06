"""A milestone goes with its phase.

``milestones.phase_id`` referenced ``training_phases`` with no action, so the
account-deletion cascade (athletes -> goals -> training_phases and, separately,
goals -> milestones) only worked when PostgreSQL happened to fire the
``goals -> milestones`` cascade before the ``training_phases`` check. The order
of referential actions is not guaranteed and follows trigger creation order,
which a dump/restore changes: the same ``DELETE FROM athletes`` that passed on
the old cluster failed on the restored one. Cascade removes the ambiguity and
matches every other edge in the goal tree.
``tests/integration/test_account_deletion.py`` seeds the chain.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "c9d4e6f8a0b1"
down_revision: str | Sequence[str] | None = "b3c4d5e6f7a8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE milestones DROP CONSTRAINT IF EXISTS milestones_phase_id_fkey")
    op.execute(
        "ALTER TABLE milestones ADD CONSTRAINT milestones_phase_id_fkey "
        "FOREIGN KEY (phase_id) REFERENCES public.training_phases (phase_id) ON DELETE CASCADE"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE milestones DROP CONSTRAINT IF EXISTS milestones_phase_id_fkey")
    op.execute(
        "ALTER TABLE milestones ADD CONSTRAINT milestones_phase_id_fkey "
        "FOREIGN KEY (phase_id) REFERENCES public.training_phases (phase_id)"
    )
