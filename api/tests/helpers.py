import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection


async def set_tenant(conn: AsyncConnection, tenant_id: uuid.UUID) -> None:
    # true = vale só até o fim da transação (é o que a API faz em app/tenancy.py)
    await conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)})


async def category_names(conn: AsyncConnection) -> list[str]:
    result = await conn.execute(text("SELECT name FROM categories ORDER BY name"))
    return list(result.scalars())
