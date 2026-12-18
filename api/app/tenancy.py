"""Contexto de tenant por requisição.

Fluxo: a dependência acha o tenant, grava seu id na sessão e executa
set_config('app.tenant_id', <id>, true) na transação. As policies de RLS
(tenant_id = app_tenant_id()) leem esse valor.

Regras que sustentam o isolamento:
- is_local = true: o valor morre com a transação e não vaza para outra requisição
  que reaproveite a mesma conexão do pool.
- O listener after_begin reaplica o contexto (tenant e usuário) a CADA nova transação da sessão. Assim,
  um session.commit() no meio do endpoint não deixa as próximas consultas sem tenant.
- Sem contexto, o RLS não devolve nada (falha fechada).
"""

import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import event, select, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session, SessionTransaction

from app.db import get_sessionmaker
from app.errors import AppError
from app.models import Tenant

_SET_TENANT = text("SELECT set_config('app.tenant_id', :tenant_id, true)")
_SET_USER = text("SELECT set_config('app.user_id', :user_id, true)")


@event.listens_for(Session, "after_begin")
def _apply_tenant_on_begin(
    session: Session, transaction: SessionTransaction, connection: Connection
) -> None:
    tenant_id = session.info.get("tenant_id")
    if tenant_id is not None:
        connection.execute(_SET_TENANT, {"tenant_id": str(tenant_id)})
    user_id = session.info.get("user_id")
    if user_id is not None:
        connection.execute(_SET_USER, {"user_id": str(user_id)})


async def bind_tenant(session: AsyncSession, tenant_id: uuid.UUID) -> None:
    """Fixa o tenant na sessão e na transação em andamento."""
    session.info["tenant_id"] = tenant_id
    await session.execute(_SET_TENANT, {"tenant_id": str(tenant_id)})


async def bind_user(session: AsyncSession, user_id: uuid.UUID) -> None:
    """Fixa o usuário autenticado na sessão e na transação em andamento (app.user_id).

    Com ele a policy de `memberships` deixa o usuário ver os próprios vínculos mesmo
    antes de escolher um tenant.
    """
    session.info["user_id"] = user_id
    await session.execute(_SET_USER, {"user_id": str(user_id)})


async def tenant_session_by_slug(
    slug: str,
    sessionmaker: async_sessionmaker[AsyncSession] = Depends(get_sessionmaker),
) -> AsyncIterator[AsyncSession]:
    """Sessão com RLS ativa para o tenant do `{slug}` da URL (rotas públicas do cardápio).

    Faz commit ao fim da requisição; em qualquer exceção, rollback. Os endpoints não
    precisam (nem devem) chamar commit. No Dia 6 entra a variante que lê o tenant do JWT.
    """
    async with sessionmaker() as session:
        # tenants é global (sem RLS), então a busca por slug funciona sem contexto
        tenant_id = await session.scalar(select(Tenant.id).where(Tenant.slug == slug.lower()))
        if tenant_id is None:
            raise AppError(404, "cafe_not_found", "Cafeteria não encontrada")
        await bind_tenant(session, tenant_id)
        yield session
        await session.commit()


TenantSession = Annotated[AsyncSession, Depends(tenant_session_by_slug)]
