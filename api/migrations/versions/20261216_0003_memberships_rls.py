"""memberships rls

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-16 20:43:32.819103
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Usuário autenticado da transação atual (app.user_id), definido pela API depois do login.
    op.execute(
        """
        CREATE FUNCTION app_user_id() RETURNS uuid
        LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$
        """
    )

    op.execute("ALTER TABLE memberships ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE memberships FORCE ROW LEVEL SECURITY")

    # Ler: os vínculos do próprio usuário (para listar "minhas cafeterias" antes de escolher uma)
    # OU todos os vínculos do tenant atual (equipe da cafeteria).
    op.execute(
        """
        CREATE POLICY membership_select ON memberships FOR SELECT
            USING (
                tenant_id = (SELECT app_tenant_id())
                OR user_id = (SELECT app_user_id())
            )
        """
    )
    # Escrever: só dentro do contexto de um tenant. Ter só o contexto de usuário NÃO basta:
    # senão qualquer usuário poderia se tornar membro (ou dono) de qualquer cafeteria.
    op.execute(
        """
        CREATE POLICY membership_insert ON memberships FOR INSERT
            WITH CHECK (tenant_id = (SELECT app_tenant_id()))
        """
    )
    op.execute(
        """
        CREATE POLICY membership_update ON memberships FOR UPDATE
            USING (tenant_id = (SELECT app_tenant_id()))
            WITH CHECK (tenant_id = (SELECT app_tenant_id()))
        """
    )
    op.execute(
        """
        CREATE POLICY membership_delete ON memberships FOR DELETE
            USING (tenant_id = (SELECT app_tenant_id()))
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY membership_delete ON memberships")
    op.execute("DROP POLICY membership_update ON memberships")
    op.execute("DROP POLICY membership_insert ON memberships")
    op.execute("DROP POLICY membership_select ON memberships")
    op.execute("ALTER TABLE memberships NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE memberships DISABLE ROW LEVEL SECURITY")
    op.execute("DROP FUNCTION app_user_id()")
