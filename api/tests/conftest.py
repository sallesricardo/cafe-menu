import asyncio
import uuid
from collections.abc import AsyncIterator

import pytest
from argon2 import PasswordHasher
from helpers import ALFA, BETA, add_membership, cookie, login_token, owner_sql, register
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app import security
from app.config import settings
from app.db import get_sessionmaker
from app.main import app


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    """Sessão com a conexão do DB_USER (a das migrations), revertida ao fim de cada teste.

    Requer o banco migrado: `alembic upgrade head`.
    Atenção: em dev esse papel é superusuário e ignora RLS. Testes de isolamento entre
    tenants devem usar settings.database_url (papel da API), não esta fixture.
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


@pytest.fixture
async def tenants() -> AsyncIterator[tuple[uuid.UUID, uuid.UUID]]:
    """Dois tenants com categorias, criados pela conexão do dono e removidos ao final.

    A: slug rls-test-a, categorias Cafés e Doces. B: slug rls-test-b, categoria Salgados.
    """
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM tenants WHERE slug LIKE 'rls-test-%'"))
        rows = (
            await conn.execute(
                text(
                    "INSERT INTO tenants (slug, name) VALUES ('rls-test-a', 'A'), "
                    "('rls-test-b', 'B') RETURNING id, slug"
                )
            )
        ).all()
        ids = {r.slug: r.id for r in rows}
        a, b = ids["rls-test-a"], ids["rls-test-b"]
        await conn.execute(
            text(
                "INSERT INTO categories (tenant_id, name) VALUES "
                "(:a, 'Cafés'), (:a, 'Doces'), (:b, 'Salgados')"
            ),
            {"a": a, "b": b},
        )
    yield a, b
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM tenants WHERE slug LIKE 'rls-test-%'"))
    await engine.dispose()


@pytest.fixture
async def api_sessionmaker() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """Fábrica de sessões do papel da API, com um pool pequeno de propósito: poucas conexões
    atendendo muitas requisições de tenants diferentes é onde um vazamento apareceria.
    Uma por teste, porque o engine global ficaria preso ao event loop do primeiro teste.
    """
    engine = create_async_engine(settings.database_url, pool_size=5, max_overflow=0)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


@pytest.fixture
async def client(api_sessionmaker) -> AsyncIterator[AsyncClient]:
    app.dependency_overrides[get_sessionmaker] = lambda: api_sessionmaker
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
async def category_ids(tenants) -> dict[str, uuid.UUID]:
    """Id de cada categoria criada por `tenants`, indexado pelo nome (Cafés, Doces, Salgados)."""
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.connect() as conn:
        rows = await conn.execute(
            text("SELECT id, name FROM categories WHERE tenant_id = ANY(:t)"),
            {"t": list(tenants)},
        )
        ids = {r.name: r.id for r in rows}
    await engine.dispose()
    return ids


@pytest.fixture
async def api_conn(tenants) -> AsyncIterator[AsyncConnection]:
    """Conexão crua do papel da API (sem contexto de tenant até o teste definir um).

    Depende de `tenants` para ser desmontada ANTES dele: o rollback libera os locks, senão o
    DELETE da limpeza dos tenants espera para sempre.
    """
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    async with engine.connect() as conn:
        yield conn
        await conn.rollback()
    await engine.dispose()


@pytest.fixture(autouse=True)
def fast_password_hashing(monkeypatch):
    """argon2 com custo mínimo nos testes (o padrão de produção levaria ~100 ms por hash)."""
    monkeypatch.setattr(
        security, "_hasher", PasswordHasher(time_cost=1, memory_cost=8, parallelism=1)
    )


async def _clean_panel_data() -> None:
    await owner_sql("DELETE FROM tenants WHERE slug LIKE 'cat-test-%'")
    await owner_sql("DELETE FROM users WHERE email LIKE 'cat-test-%'")


@pytest.fixture
async def team(client):
    """Quatro pessoas na cafeteria Alfa (dono, admin, equipe e alguém sem vínculo) e o dono da
    cafeteria Beta, para tentar atravessar o isolamento. Devolve os headers de login de cada um."""
    await _clean_panel_data()

    async def signup(tag: str, **extra) -> tuple[dict, dict]:
        email = f"cat-test-{tag}-{uuid.uuid4().hex[:6]}@example.com"
        r = await register(client, email, **extra)
        assert r.status_code == 201, r.text
        return r.json(), cookie(await login_token(client, email))

    owner, owner_h = await signup("owner", cafe_name="Cat Test Alfa")
    beta, beta_h = await signup("beta", cafe_name="Cat Test Beta")
    admin, admin_h = await signup("admin")
    staff, staff_h = await signup("staff")
    _, outsider_h = await signup("outsider")

    alfa_id = uuid.UUID(owner["tenant"]["tenant_id"])
    await add_membership(alfa_id, uuid.UUID(admin["id"]), "admin")
    await add_membership(alfa_id, uuid.UUID(staff["id"]), "staff")
    assert owner["tenant"]["slug"] == ALFA and beta["tenant"]["slug"] == BETA
    yield {
        "owner": owner_h,
        "admin": admin_h,
        "staff": staff_h,
        "outsider": outsider_h,
        "beta_owner": beta_h,
        "alfa_id": alfa_id,
        "beta_id": uuid.UUID(beta["tenant"]["tenant_id"]),
        "admin_id": uuid.UUID(admin["id"]),
    }
    await _clean_panel_data()


async def _noise(insert: bool) -> None:
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM tenants WHERE slug LIKE 'zz-noise%'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'zz-noise%'"))
        if insert:
            tenant = (
                await conn.execute(
                    text(
                        "INSERT INTO tenants (slug, name) VALUES ('zz-noise-cafe', 'Ruido') RETURNING id"
                    )
                )
            ).scalar_one()
            user = (
                await conn.execute(
                    text("INSERT INTO users (email) VALUES ('zz-noise@example.com') RETURNING id")
                )
            ).scalar_one()
            # com o contexto do tenant (o RLS forçado vale também para o dono, se não for superusuário)
            await conn.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant)}
            )
            await conn.execute(
                text("INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, 'owner')"),
                {"t": tenant, "u": user},
            )
            category = (
                await conn.execute(
                    text("INSERT INTO categories (name) VALUES ('Ruido') RETURNING id")
                )
            ).scalar_one()
            item = (
                await conn.execute(
                    text(
                        "INSERT INTO items (category_id, name, price_cents) "
                        "VALUES (:c, 'Item de ruido', 100) RETURNING id"
                    ),
                    {"c": category},
                )
            ).scalar_one()
            await conn.execute(
                text("INSERT INTO item_options (item_id, kind, name) VALUES (:i, 'size', 'Ruido')"),
                {"i": item},
            )
    await engine.dispose()


@pytest.fixture(scope="session", autouse=True)
def background_noise():
    """Dados que já existem no banco durante TODOS os testes (cafeteria, usuário, vínculo, categoria,
    item e opção). Na prática o banco de desenvolvimento nunca está vazio (seed, cadastros feitos à
    mão no /docs): um teste que dependa de tabela vazia, ou que consulte sem filtrar pelos próprios
    dados, passa a falhar sempre, em vez de só na máquina de quem já testou manualmente."""
    asyncio.run(_noise(insert=True))
    yield
    asyncio.run(_noise(insert=False))
