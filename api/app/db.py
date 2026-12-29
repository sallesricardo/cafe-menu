from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings

engine = create_async_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    """Dependência que entrega a fábrica de sessões (os testes a substituem por uma própria)."""
    return SessionLocal


SessionMakerDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_sessionmaker)]


async def get_session(
    sessionmaker: SessionMakerDep,
) -> AsyncIterator[AsyncSession]:
    """Sessão SEM contexto de tenant: só para tabelas globais (health, tenants, users)."""
    async with sessionmaker() as session, session.begin():
        yield session
