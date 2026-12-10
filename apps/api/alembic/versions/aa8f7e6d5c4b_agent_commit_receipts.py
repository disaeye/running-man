"""Store the authoritative draft receipt and pre-change rows for audit.

Revision ID: aa8f7e6d5c4b
Revises: c9d4e6f8a0b1
"""

from alembic import op

revision = "aa8f7e6d5c4b"
down_revision = "c9d4e6f8a0b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE plan_revisions ADD COLUMN agent_receipt JSONB NULL")
    op.execute("ALTER TABLE plan_revisions ADD COLUMN agent_before_rows JSONB NULL")


def downgrade() -> None:
    op.execute("ALTER TABLE plan_revisions DROP COLUMN agent_before_rows")
    op.execute("ALTER TABLE plan_revisions DROP COLUMN agent_receipt")
