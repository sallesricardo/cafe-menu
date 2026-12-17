"""RLS da tabela memberships, como o papel da API.

Ler: os próprios vínculos (contexto de usuário) OU os de um tenant (contexto de tenant).
Escrever: só com contexto de tenant. Ter apenas o contexto de usuário não permite se
tornar membro (nem promover o próprio papel) em nenhuma cafeteria.
"""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings


@pytest.fixture
async def members(tenants):
    """u1 → A (owner); u2 → B (owner); u3 → A e B (staff). Criados pelo dono do schema."""
    a, b = tenants
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'rls-test-u%'"))
        rows = await conn.execute(
            text(
                "INSERT INTO users (email) VALUES "
                "('rls-test-u1@example.com'), ('rls-test-u2@example.com'), "
                "('rls-test-u3@example.com') RETURNING id, email"
            )
        )
        ids = {r.email.split("@")[0][-1]: r.id for r in rows}  # '1', '2', '3'
        u1, u2, u3 = ids["1"], ids["2"], ids["3"]
        for tenant, user, role in [
            (a, u1, "owner"),
            (b, u2, "owner"),
            (a, u3, "staff"),
            (b, u3, "staff"),
        ]:
            await conn.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant)}
            )
            await conn.execute(
                text("INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, :r)"),
                {"t": tenant, "u": user, "r": role},
            )
    yield {"a": a, "b": b, "u1": u1, "u2": u2, "u3": u3}
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'rls-test-u%'"))
    await engine.dispose()


@pytest.fixture
async def conn(members) -> AsyncIterator[AsyncConnection]:
    # depende de `members` para ser desmontada antes dele (libera os locks do rollback)
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    async with engine.connect() as c:
        yield c
        await c.rollback()
    await engine.dispose()


async def context(conn, *, tenant=None, user=None) -> None:
    if tenant is not None:
        await conn.execute(text("SELECT set_config('app.tenant_id', :v, true)"), {"v": str(tenant)})
    if user is not None:
        await conn.execute(text("SELECT set_config('app.user_id', :v, true)"), {"v": str(user)})


async def visible(conn) -> set[tuple]:
    rows = await conn.execute(text("SELECT user_id, tenant_id FROM memberships"))
    return {(r.user_id, r.tenant_id) for r in rows}


async def test_no_context_sees_nothing(conn, members):
    assert await visible(conn) == set()


async def test_user_context_sees_only_own_memberships(conn, members):
    m = members
    await context(conn, user=m["u1"])
    assert await visible(conn) == {(m["u1"], m["a"])}
    await conn.rollback()
    await context(conn, user=m["u3"])
    assert await visible(conn) == {(m["u3"], m["a"]), (m["u3"], m["b"])}


async def test_tenant_context_sees_the_team_of_that_tenant_only(conn, members):
    m = members
    await context(conn, tenant=m["a"])
    assert await visible(conn) == {(m["u1"], m["a"]), (m["u3"], m["a"])}


async def test_tenant_and_user_contexts_are_combined(conn, members):
    m = members
    await context(conn, tenant=m["a"], user=m["u2"])
    assert await visible(conn) == {(m["u1"], m["a"]), (m["u3"], m["a"]), (m["u2"], m["b"])}


async def test_tenant_context_can_add_a_member_to_its_own_tenant(conn, members):
    m = members
    await context(conn, tenant=m["a"])
    await conn.execute(
        text("INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, 'staff')"),
        {"t": m["a"], "u": m["u2"]},
    )
    assert (m["u2"], m["a"]) in await visible(conn)


async def test_cannot_add_a_member_to_another_tenant(conn, members):
    m = members
    await context(conn, tenant=m["a"])
    with pytest.raises(DBAPIError, match="row-level security"):
        await conn.execute(
            text("INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, 'staff')"),
            {"t": m["b"], "u": m["u1"]},
        )


async def test_user_context_alone_cannot_join_a_tenant(conn, members):
    """Sem esta regra, qualquer usuário logado viraria dono de qualquer cafeteria."""
    m = members
    await context(conn, user=m["u1"])
    with pytest.raises(DBAPIError, match="row-level security"):
        await conn.execute(
            text("INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, 'owner')"),
            {"t": m["b"], "u": m["u1"]},
        )


async def test_user_context_alone_cannot_change_own_role(conn, members):
    m = members
    await context(conn, user=m["u3"])  # u3 é staff em A
    result = await conn.execute(
        text("UPDATE memberships SET role = 'owner' WHERE user_id = :u AND tenant_id = :t"),
        {"u": m["u3"], "t": m["a"]},
    )
    assert result.rowcount == 0
    role = await conn.execute(
        text("SELECT role FROM memberships WHERE user_id = :u AND tenant_id = :t"),
        {"u": m["u3"], "t": m["a"]},
    )
    assert role.scalar_one() == "staff"


async def test_user_context_alone_cannot_delete_memberships(conn, members):
    m = members
    await context(conn, user=m["u3"])
    result = await conn.execute(text("DELETE FROM memberships WHERE user_id = :u"), {"u": m["u3"]})
    assert result.rowcount == 0


async def test_tenant_context_can_change_roles_inside_its_tenant_only(conn, members):
    m = members
    await context(conn, tenant=m["a"])
    own = await conn.execute(
        text("UPDATE memberships SET role = 'admin' WHERE user_id = :u AND tenant_id = :t"),
        {"u": m["u3"], "t": m["a"]},
    )
    other = await conn.execute(
        text("UPDATE memberships SET role = 'admin' WHERE user_id = :u AND tenant_id = :t"),
        {"u": m["u3"], "t": m["b"]},
    )
    assert (own.rowcount, other.rowcount) == (1, 0)
