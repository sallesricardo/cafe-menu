"""items and item options

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-17 14:44:56.582475
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # alvo das FKs compostas de items: precisa existir antes das tabelas que apontam para ele
    op.create_unique_constraint(
        op.f("uq_categories_tenant_id_id"), "categories", ["tenant_id", "id"]
    )
    op.create_table(
        "items",
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("description", sa.String(), nullable=True),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), server_default="0", nullable=False),
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "tenant_id", sa.Uuid(), server_default=sa.text("app_tenant_id()"), nullable=False
        ),
        sa.CheckConstraint(
            "char_length(btrim(name)) BETWEEN 1 AND 80", name=op.f("ck_items_name_length")
        ),
        sa.CheckConstraint(
            "description IS NULL OR char_length(description) <= 500",
            name=op.f("ck_items_description_length"),
        ),
        sa.CheckConstraint("price_cents BETWEEN 0 AND 10000000", name=op.f("ck_items_price_range")),
        sa.ForeignKeyConstraint(
            ["tenant_id", "category_id"],
            ["categories.tenant_id", "categories.id"],
            name="fk_items_category_same_tenant",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_items_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_items")),
        sa.UniqueConstraint("tenant_id", "id", name="uq_items_tenant_id_id"),
    )
    op.create_index(
        "uq_items_category_name_lower",
        "items",
        ["category_id", sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_table(
        "item_options",
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("price_cents", sa.Integer(), server_default="0", nullable=False),
        sa.Column("position", sa.Integer(), server_default="0", nullable=False),
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "tenant_id", sa.Uuid(), server_default=sa.text("app_tenant_id()"), nullable=False
        ),
        sa.CheckConstraint("kind IN ('size', 'addon')", name=op.f("ck_item_options_kind_valid")),
        sa.CheckConstraint(
            "char_length(btrim(name)) BETWEEN 1 AND 60", name=op.f("ck_item_options_name_length")
        ),
        sa.CheckConstraint(
            "price_cents BETWEEN 0 AND 10000000", name=op.f("ck_item_options_price_range")
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id", "item_id"],
            ["items.tenant_id", "items.id"],
            name="fk_item_options_item_same_tenant",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_item_options_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_item_options")),
    )
    op.create_index(
        "uq_item_options_item_kind_name_lower",
        "item_options",
        ["item_id", "kind", sa.literal_column("lower(name)")],
        unique=True,
    )

    # RLS igual ao de categories: ENABLE + FORCE e uma policy por tenant
    for table in ("items", "item_options"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY tenant_isolation ON {table}
                USING (tenant_id = (SELECT app_tenant_id()))
                WITH CHECK (tenant_id = (SELECT app_tenant_id()))
            """
        )


def downgrade() -> None:
    # as policies saem junto com as tabelas
    op.drop_index("uq_item_options_item_kind_name_lower", table_name="item_options")
    op.drop_table("item_options")
    op.drop_index("uq_items_category_name_lower", table_name="items")
    op.drop_table("items")
    op.drop_constraint(op.f("uq_categories_tenant_id_id"), "categories", type_="unique")
