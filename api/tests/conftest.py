from collections.abc import AsyncIterator

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    """Sessão com a conexão do DB_USER (a das migrations), revertida ao fim de cada teste.

    Requer o banco migrado: `alembic upgrade head`.
    Atenção: em dev esse papel é superusuário e ignora RLS. Testes de isolamento entre
    tenants (Dia 5) devem usar settings.database_url (papel da API), não esta fixture.
    """
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.connect() as conn:
        outer = await conn.begin()
        s = AsyncSession(
            bind=conn, expire_on_commit=False, join_transaction_mode="create_savepoint"
        )
        try:
            yield s
        finally:
            await s.close()
            await outer.rollback()
    await engine.dispose()
