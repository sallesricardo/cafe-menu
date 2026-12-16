"""O contexto de tenant da requisição até o RLS, passando pelo pool de conexões."""

import asyncio

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text

from app.db import get_sessionmaker
from app.models import Category
from app.tenancy import TenantSession


async def names(client, slug: str) -> list[str]:
    r = await client.get(f"/t/{slug}/categories")
    assert r.status_code == 200
    return [c["name"] for c in r.json()]


async def test_each_slug_returns_only_its_tenant_categories(client, tenants):
    assert await names(client, "rls-test-a") == ["Cafés", "Doces"]
    assert await names(client, "rls-test-b") == ["Salgados"]


async def test_unknown_slug_is_404(client, tenants):
    r = await client.get("/t/nao-existe/categories")
    assert r.status_code == 404


async def test_slug_is_case_insensitive(client, tenants):
    assert await names(client, "RLS-Test-B") == ["Salgados"]


async def test_concurrent_requests_never_mix_tenants(client, tenants):
    """60 requisições alternando A e B em um pool de 5 conexões: cada resposta só pode
    conter dados do próprio tenant, mesmo reaproveitando conexões entre tenants."""
    expected = {"rls-test-a": ["Cafés", "Doces"], "rls-test-b": ["Salgados"]}
    slugs = ["rls-test-a", "rls-test-b"] * 30

    results = await asyncio.gather(*(names(client, s) for s in slugs))

    assert all(got == expected[slug] for slug, got in zip(slugs, results, strict=True))


async def test_connection_is_clean_after_requests(client, api_sessionmaker, tenants):
    await asyncio.gather(*(names(client, "rls-test-a") for _ in range(10)))

    # conexões recicladas do pool chegam sem contexto: o RLS não devolve nada
    async with api_sessionmaker() as s:
        assert (await s.execute(text("SELECT count(*) FROM categories"))).scalar_one() == 0
        current = await s.execute(text("SELECT current_setting('app.tenant_id', true)"))
        assert current.scalar_one() in (None, "")


@pytest.fixture
async def write_client(api_sessionmaker):
    """App só de teste com rotas de escrita (a API pública real só lê)."""
    test_app = FastAPI()

    @test_app.post("/t/{slug}/categories")
    async def create(session: TenantSession, name: str):
        session.add(Category(name=name))  # sem tenant_id: o default vem do contexto
        await session.flush()
        return {"ok": True}

    @test_app.post("/t/{slug}/two-transactions")
    async def two_transactions(session: TenantSession):
        session.add(Category(name="antes-do-commit"))
        await session.commit()  # encerra a transação no meio da requisição
        session.add(Category(name="depois-do-commit"))  # nova transação: contexto reaplicado
        await session.flush()
        return {"ok": True}

    @test_app.get("/t/{slug}/boom")
    async def boom(session: TenantSession):
        session.add(Category(name="nao-deve-ficar"))
        await session.flush()
        raise RuntimeError("falha no meio da requisição")

    test_app.dependency_overrides[get_sessionmaker] = lambda: api_sessionmaker
    transport = ASGITransport(app=test_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def owner_view(session, slug: str) -> list[str]:
    """Lê como dono do schema (superusuário em dev), ignorando RLS.

    Sem ORDER BY no SQL: a ordem de texto depende da collation do banco (C põe maiúsculas
    antes; en_US ignora caixa). Os testes comparam conjuntos ordenados em Python.
    """
    rows = await session.execute(
        text(
            "SELECT c.name FROM categories c JOIN tenants t ON t.id = c.tenant_id WHERE t.slug = :s"
        ),
        {"s": slug},
    )
    return sorted(rows.scalars())


async def test_insert_without_tenant_id_lands_in_the_right_tenant(write_client, tenants, session):
    r = await write_client.post("/t/rls-test-a/categories", params={"name": "Bebidas"})
    assert r.status_code == 200

    assert "Bebidas" in await owner_view(session, "rls-test-a")
    assert "Bebidas" not in await owner_view(session, "rls-test-b")


async def test_context_survives_a_commit_in_the_middle_of_the_request(
    write_client, tenants, session
):
    r = await write_client.post("/t/rls-test-b/two-transactions")
    assert r.status_code == 200

    assert await owner_view(session, "rls-test-b") == sorted(
        ["Salgados", "antes-do-commit", "depois-do-commit"]
    )


async def test_failed_request_is_rolled_back(write_client, tenants, session):
    r = await write_client.get("/t/rls-test-a/boom")
    assert r.status_code == 500

    assert "nao-deve-ficar" not in await owner_view(session, "rls-test-a")


async def test_orm_select_is_filtered_by_rls_without_where(api_sessionmaker, tenants):
    from app.tenancy import bind_tenant

    a, _ = tenants
    async with api_sessionmaker() as s:
        await bind_tenant(s, a)
        rows = (await s.scalars(select(Category).order_by(Category.name))).all()
        assert [c.name for c in rows] == ["Cafés", "Doces"]
