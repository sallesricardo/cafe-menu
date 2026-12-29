"""tenant branding

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-29 20:14:44.895023
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("tenants", sa.Column("theme_color", sa.String(), nullable=True))
    op.add_column("tenants", sa.Column("logo_key", sa.String(), nullable=True))
    op.add_column("tenants", sa.Column("cover_key", sa.String(), nullable=True))
    # o autogenerate não enxerga CHECK constraints: esta é manual, e vem DEPOIS das colunas
    op.create_check_constraint(
        op.f("ck_tenants_theme_color_format"),
        "tenants",
        "theme_color IS NULL OR theme_color ~ '^#[0-9a-f]{6}$'",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_tenants_theme_color_format"), "tenants", type_="check")
    op.drop_column("tenants", "cover_key")
    op.drop_column("tenants", "logo_key")
    op.drop_column("tenants", "theme_color")
