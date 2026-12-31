"""item availability and featured

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-30 03:18:38.062874
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "items", sa.Column("available", sa.Boolean(), server_default="true", nullable=False)
    )
    op.add_column(
        "items", sa.Column("featured", sa.Boolean(), server_default="false", nullable=False)
    )


def downgrade() -> None:
    op.drop_column("items", "featured")
    op.drop_column("items", "available")
