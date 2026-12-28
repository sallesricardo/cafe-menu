"""Acesso às rotas do painel: o tenant vem da URL e é validado pelos vínculos do usuário.

Fluxo de `/admin/{slug}/...`:
1. `CurrentUser` autentica pelo cookie e já deixa o contexto de usuário na transação;
2. busca o tenant pelo slug (tabela global) e o vínculo do usuário com ele, lido pelo RLS de
   `memberships` com o contexto de usuário;
3. sem vínculo (ou slug inexistente), 404: quem não participa não descobre nada;
4. só então define o contexto de tenant, e o RLS passa a valer para as demais tabelas;
5. `require_role` confere o papel (403 se não for suficiente).

O vínculo é lido a cada requisição, então remover alguém da equipe vale na hora.
"""

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser
from app.errors import AppError
from app.models import Membership, Role, Tenant, User
from app.tenancy import bind_tenant


@dataclass
class TenantAccess:
    session: AsyncSession  # com contexto de usuário e de tenant
    user: User
    tenant: Tenant
    role: Role


async def tenant_member(slug: str, auth: CurrentUser) -> TenantAccess:
    tenant = await auth.session.scalar(select(Tenant).where(Tenant.slug == slug.lower()))
    role = None
    if tenant is not None:
        role = await auth.session.scalar(
            select(Membership.role).where(
                Membership.user_id == auth.user.id, Membership.tenant_id == tenant.id
            )
        )
    if tenant is None or role is None:
        raise AppError(404, "cafe_not_found", "Cafeteria não encontrada")

    await bind_tenant(auth.session, tenant.id)
    return TenantAccess(session=auth.session, user=auth.user, tenant=tenant, role=Role(role))


def require_role(*allowed: Role):
    async def dependency(
        access: Annotated[TenantAccess, Depends(tenant_member)],
    ) -> TenantAccess:
        if access.role not in allowed:
            raise AppError(403, "forbidden", "Sem permissão para esta ação")
        return access

    return dependency


# Qualquer participante da cafeteria (owner, admin ou staff)
Member = Annotated[TenantAccess, Depends(tenant_member)]
# Quem gerencia o cardápio
Manager = Annotated[TenantAccess, Depends(require_role(Role.OWNER, Role.ADMIN))]


async def menu_changed(access: "TenantAccess") -> None:
    """Marca que o cardápio desta cafeteria mudou. O aviso ao frontend sai DEPOIS do commit
    (ver `auth_context`): avisar antes faria o cache ser recriado com dados ainda não salvos."""
    access.session.info["menu_changed_slug"] = access.tenant.slug
