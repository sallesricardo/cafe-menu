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
    return r.cookies["access_token"]


def cookie(token: str) -> dict[str, str]:
    return {"Cookie": f"access_token={token}"}
