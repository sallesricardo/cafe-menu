"""categories with rls

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-16 00:44:33.646197
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Tenant da transação atual, definido pela API com set_config('app.tenant_id', ..., true).
    # nullif: depois de um commit o valor volta a '' (e '' não é um uuid válido).
    # Sem contexto => NULL => nenhuma linha passa na policy (falha fechada).
    op.execute(
        """
        CREATE FUNCTION app_tenant_id() RETURNS uuid
        LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$
        """
    )

    op.create_table(
        "categories",
        sa.Column("name", sa.String(), nullable=False),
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
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name=op.f("fk_categories_tenant_id_tenants"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_categories")),
        sa.UniqueConstraint("tenant_id", "name", name="uq_categories_tenant_name"),
    )

    # RLS: ENABLE liga a política; FORCE faz valer até para o dono da tabela.
    # O (SELECT ...) faz o Postgres avaliar a função uma vez por consulta, não por linha.
    op.execute("ALTER TABLE categories ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE categories FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY tenant_isolation ON categories
            USING (tenant_id = (SELECT app_tenant_id()))
            WITH CHECK (tenant_id = (SELECT app_tenant_id()))
        """
    )


def downgrade() -> None:
    op.drop_table("categories")  # leva a policy junto
    op.execute("DROP FUNCTION app_tenant_id()")
