"""Isolamento entre tenants. Estes testes conectam como o papel da API (DB_CAFE_USER),
o mesmo de produção, e não como o dono do schema (que em dev é superusuário e ignora RLS).
Requer o banco migrado: `alembic upgrade head`.
"""

import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings

# Tabelas com tenant_id que ainda NÃO têm RLS por decisão adiada (policy depende do
# login, Dia 6). Ao tratar, remova da lista: o teste passa a exigir RLS nelas também.
RLS_EXEMPT = {"memberships"}


@pytest.fixture
async def tenants() -> AsyncIterator[tuple[uuid.UUID, uuid.UUID]]:
    """Dois tenants com categorias, criados pela conexão do dono e removidos ao final."""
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
async def api_conn(tenants) -> AsyncIterator[AsyncConnection]:
    # depende de `tenants` para ser desmontada ANTES dele: o rollback libera os locks,
    # senão o DELETE da limpeza dos tenants espera para sempre.
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    async with engine.connect() as conn:
        yield conn
        await conn.rollback()
    await engine.dispose()


async def set_tenant(conn: AsyncConnection, tenant_id: uuid.UUID) -> None:
    # true = vale só até o fim da transação (é o que a API fará no Dia 4)
    await conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)})


async def category_names(conn: AsyncConnection) -> list[str]:
    result = await conn.execute(text("SELECT name FROM categories ORDER BY name"))
    return list(result.scalars())


async def test_api_role_does_not_bypass_rls(api_conn: AsyncConnection):
    row = (
        await api_conn.execute(
            text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
        )
    ).one()
    assert (row.rolsuper, row.rolbypassrls) == (False, False)


async def test_without_tenant_context_nothing_is_visible(api_conn, tenants):
    assert await category_names(api_conn) == []


async def test_without_tenant_context_insert_is_rejected(api_conn, tenants):
    a, _ = tenants
    with pytest.raises(DBAPIError, match="row-level security"):
        await api_conn.execute(
            text("INSERT INTO categories (tenant_id, name) VALUES (:t, 'x')"), {"t": a}
        )


async def test_each_tenant_sees_only_its_own_rows(api_conn, tenants):
    a, b = tenants
    await set_tenant(api_conn, a)
    assert await category_names(api_conn) == ["Cafés", "Doces"]
    await api_conn.rollback()

    await set_tenant(api_conn, b)
    assert await category_names(api_conn) == ["Salgados"]


async def test_cannot_insert_row_for_another_tenant(api_conn, tenants):
    a, b = tenants
    await set_tenant(api_conn, a)
    with pytest.raises(DBAPIError, match="row-level security"):
        await api_conn.execute(
            text("INSERT INTO categories (tenant_id, name) VALUES (:t, 'invasor')"), {"t": b}
        )


async def test_tenant_id_defaults_to_current_tenant(api_conn, tenants):
    a, _ = tenants
    await set_tenant(api_conn, a)
    result = await api_conn.execute(
        text("INSERT INTO categories (name) VALUES ('Novo') RETURNING tenant_id")
    )
    assert result.scalar_one() == a


async def test_cannot_update_or_delete_rows_of_another_tenant(api_conn, tenants):
    a, b = tenants
    await set_tenant(api_conn, a)

    hit_b = await api_conn.execute(
        text("UPDATE categories SET name = 'hack' WHERE tenant_id = :b"), {"b": b}
    )
    assert hit_b.rowcount == 0
    gone_b = await api_conn.execute(text("DELETE FROM categories WHERE tenant_id = :b"), {"b": b})
    assert gone_b.rowcount == 0

    # um UPDATE sem WHERE só alcança as linhas do próprio tenant (2 de A)
    mine = await api_conn.execute(text("UPDATE categories SET position = 9"))
    assert mine.rowcount == 2


async def test_cannot_move_a_row_to_another_tenant(api_conn, tenants):
    a, b = tenants
    await set_tenant(api_conn, a)
    with pytest.raises(DBAPIError, match="row-level security"):
        await api_conn.execute(
            text("UPDATE categories SET tenant_id = :b WHERE name = 'Cafés'"), {"b": b}
        )


async def test_tenant_context_does_not_leak_after_commit(api_conn, tenants):
    a, _ = tenants
    await set_tenant(api_conn, a)
    assert len(await category_names(api_conn)) == 2
    await api_conn.commit()

    # mesma conexão, nova transação: o contexto voltou a vazio e a consulta falha fechada
    assert await category_names(api_conn) == []
    current = await api_conn.execute(text("SELECT current_setting('app.tenant_id', true)"))
    assert current.scalar_one() in (None, "")


async def test_every_tenant_table_has_forced_rls_and_a_policy(api_conn):
    """Rede de segurança: tabela nova com tenant_id sem RLS quebra o teste."""
    rows = (
        await api_conn.execute(
            text(
                """
                SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
                       (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                JOIN pg_attribute a ON a.attrelid = c.oid
                     AND a.attname = 'tenant_id' AND NOT a.attisdropped
                WHERE n.nspname = 'public' AND c.relkind = 'r'
                """
            )
        )
    ).all()
    tables = {r.relname: r for r in rows}

    assert "categories" in tables  # evita um teste vazio
    missing = [
        name
        for name, r in tables.items()
        if name not in RLS_EXEMPT
        and not (r.relrowsecurity and r.relforcerowsecurity and r.policies >= 1)
    ]
    assert missing == [], f"tabelas com tenant_id sem RLS completa: {missing}"
