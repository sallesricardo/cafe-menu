"""Criação de cafeterias (tenants).

Tudo acontece na transação da requisição: o tenant (tabela global), o contexto de tenant e o
vínculo de dono. Esse é exatamente o caminho que a policy de `memberships` permite: só se escreve
um vínculo depois de definir o contexto do tenant.
"""

import re
import unicodedata
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Membership, Role, Tenant
from app.tenancy import bind_tenant

MAX_SLUG_LENGTH = 63  # cabe em um rótulo de DNS (subdomínio); o banco também exige
FALLBACK_SLUG = "cafeteria"

# Endereços que não podem virar cafeteria: colidiriam com rotas, subdomínios e páginas do sistema.
RESERVED_SLUGS = frozenset(
    {
        "admin", "api", "app", "assets", "auth", "blog", "cafeteria", "cardapio", "dashboard",
        "docs", "health", "help", "ajuda", "login", "logout", "mail", "menu", "painel", "public",
        "register", "root", "signup", "static", "status", "support", "suporte", "tenant",
        "tenants", "www",
    }
)  # fmt: skip


def slugify(name: str) -> str:
    """'Café São João!' -> 'cafe-sao-joao'. Nomes sem letras ou números caem no padrão."""
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")
    slug = slug[:MAX_SLUG_LENGTH].strip("-")
    return slug if len(slug) >= 3 else FALLBACK_SLUG


def slug_candidates(base: str) -> list[str]:
    """base, base-2, base-3... até base-11, sem estourar o limite e sem endereços reservados."""
    stem = base[: MAX_SLUG_LENGTH - 4].rstrip("-")
    candidates = [base, *(f"{stem}-{n}" for n in range(2, 12))]
    return [c for c in candidates if c not in RESERVED_SLUGS]


async def create_tenant(
    session: AsyncSession, *, user_id: uuid.UUID, name: str, slug: str | None = None
) -> tuple[Tenant, Membership]:
    """Cria a cafeteria e o vínculo de dono. A sessão fica com o contexto do novo tenant.

    Com `slug` informado, ele é usado como está (409 se já existir). Sem `slug`, ele é gerado
    a partir do nome, com sufixo numérico em caso de colisão.
    """
    if slug is not None and slug in RESERVED_SLUGS:
        raise HTTPException(status_code=422, detail="Esse endereço é reservado")

    # Com o contexto de usuário definido, o RLS só mostra os vínculos do próprio usuário.
    owned = await session.scalar(
        select(func.count())
        .select_from(Membership)
        .where(Membership.user_id == user_id, Membership.role == Role.OWNER)
    )
    if owned >= settings.max_owned_tenants:
        raise HTTPException(
            status_code=403,
            detail=f"Limite de {settings.max_owned_tenants} cafeterias por conta atingido",
        )

    explicit = slug is not None
    candidates = [slug] if explicit else slug_candidates(slugify(name))

    tenant = None
    for candidate in candidates:
        try:
            # savepoint: uma colisão desfaz só esta tentativa, não a transação inteira
            async with session.begin_nested():
                tenant = Tenant(slug=candidate, name=name)
                session.add(tenant)
                await session.flush()
            break
        except IntegrityError:  # slug já usado (inclusive por uma requisição concorrente)
            tenant = None
    if tenant is None:
        detail = (
            "Esse endereço já está em uso"
            if explicit
            else "Não foi possível gerar um endereço único; informe um"
        )
        raise HTTPException(status_code=409, detail=detail)

    await bind_tenant(session, tenant.id)  # sem isso o RLS recusaria o vínculo abaixo
    membership = Membership(tenant_id=tenant.id, user_id=user_id, role=Role.OWNER)
    session.add(membership)
    await session.flush()
    return tenant, membership
