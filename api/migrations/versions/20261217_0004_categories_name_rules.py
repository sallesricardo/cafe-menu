"""categories name rules

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-17 01:37:39.530573
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # o autogenerate não enxerga CHECK constraints: esta é manual
    op.create_check_constraint(
        op.f("ck_categories_name_length"), "categories", "char_length(btrim(name)) BETWEEN 1 AND 60"
    )
    op.drop_constraint(op.f("uq_categories_tenant_name"), "categories", type_="unique")
    op.create_index(
        "uq_categories_tenant_name_lower",
        "categories",
        ["tenant_id", sa.literal_column("lower(name)")],
        unique=True,
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_categories_name_length"), "categories", type_="check")
    op.drop_index("uq_categories_tenant_name_lower", table_name="categories")
    op.create_unique_constraint(
        op.f("uq_categories_tenant_name"),
        "categories",
        ["tenant_id", "name"],
    )
