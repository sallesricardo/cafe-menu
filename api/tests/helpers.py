import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings

PASSWORD = "senha-forte-123"


async def set_tenant(conn: AsyncConnection, tenant_id: uuid.UUID) -> None:
    # true = vale só até o fim da transação (é o que a API faz em app/tenancy.py)
    await conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)})


async def category_names(conn: AsyncConnection) -> list[str]:
    result = await conn.execute(text("SELECT name FROM categories ORDER BY name"))
    return list(result.scalars())


async def owner_sql(sql: str, **params):
    """Executa SQL com a conexão do dono do schema (commit ao final); devolve as linhas, se houver."""
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        result = await conn.execute(text(sql), params)
        rows = result.all() if result.returns_rows else None
    await engine.dispose()
    return rows


async def register(client, email: str, password: str = PASSWORD, **extra):
    return await client.post("/auth/register", json={"email": email, "password": password, **extra})


async def login_token(client, email: str, password: str = PASSWORD) -> str:
    r = await client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    # o httpx guardaria o cookie e o enviaria em todas as chamadas seguintes; os testes passam
    # o token explicitamente (cookie(token)) para controlar quem está autenticado em cada uma
    client.cookies.clear()
    return r.cookies["access_token"]


def cookie(token: str) -> dict[str, str]:
    return {"Cookie": f"access_token={token}"}


async def _with_tenant(tenant_id: uuid.UUID, sql: str, **params) -> None:
    """Executa SQL como dono do schema com o contexto do tenant (memberships tem RLS forçada)."""
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)}
        )
        await conn.execute(text(sql), params)
    await engine.dispose()


async def add_membership(tenant_id: uuid.UUID, user_id: uuid.UUID, role: str) -> None:
    await _with_tenant(
        tenant_id,
        "INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, :r)",
        t=tenant_id,
        u=user_id,
        r=role,
    )


async def remove_membership(tenant_id: uuid.UUID, user_id: uuid.UUID) -> None:
    await _with_tenant(
        tenant_id,
        "DELETE FROM memberships WHERE tenant_id = :t AND user_id = :u",
        t=tenant_id,
        u=user_id,
    )


# Cafeterias dos testes do painel (criadas pela fixture `team`)
ALFA, BETA = "cat-test-alfa", "cat-test-beta"


def error_of(response) -> dict:
    """Parte `error` do corpo de uma resposta de erro: {code, message, request_id, ...}."""
    body = response.json()
    assert list(body) == ["error"], body
    return body["error"]


def error_signature(response) -> tuple[int, str, str]:
    """(status, code, message): o que não deve variar entre duas respostas equivalentes."""
    err = error_of(response)
    return response.status_code, err["code"], err["message"]
