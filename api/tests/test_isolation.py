"""Tentativas de furar o isolamento entre tenants, sempre como o papel da API.

Complementa tests/test_rls.py (RLS básico) com os caminhos que costumam vazar dados:
JOIN, subselect, adivinhar o id de outro tenant (IDOR), conflito de chave e o que o próprio
papel da API tem permissão de fazer no banco.
Requer o banco migrado: `alembic upgrade head`.
"""

import pytest
from helpers import category_names, set_tenant
from sqlalchemy import delete, text
from sqlalchemy.exc import DBAPIError

from app.config import settings
from app.models import Category
from app.tenancy import bind_tenant


async def owner_name(session, tenant_id, category_id) -> str | None:
    """Nome da categoria lido pela conexão do dono, com o contexto do tenant definido
    (assim o teste também vale se o dono não for superusuário: o RLS forçado vale para ele)."""
    await session.execute(
        text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)}
    )
    row = await session.execute(
        text("SELECT name FROM categories WHERE id = :i"), {"i": category_id}
    )
    return row.scalar_one_or_none()


# ---------------------------------------------------------------- leitura


async def test_aggregates_only_count_own_rows(api_conn, tenants):
    a, _ = tenants
    await set_tenant(api_conn, a)
    row = (
        await api_conn.execute(
            text("SELECT count(*) AS n, count(DISTINCT tenant_id) AS tenants_seen FROM categories")
        )
    ).one()
    assert (row.n, row.tenants_seen) == (2, 1)


async def test_join_with_global_table_only_returns_own_rows(api_conn, tenants):
    a, _ = tenants
    await set_tenant(api_conn, a)
    rows = (
        await api_conn.execute(
            text(
                "SELECT t.slug, c.name FROM tenants t "
                "LEFT JOIN categories c ON c.tenant_id = t.id "
                "WHERE t.slug LIKE 'rls-test-%' ORDER BY t.slug, c.name"
            )
        )
    ).all()
    # tenants é global (os dois aparecem), mas as categorias de B vêm vazias
    assert [(r.slug, r.name) for r in rows] == [
        ("rls-test-a", "Cafés"),
        ("rls-test-a", "Doces"),
        ("rls-test-b", None),
    ]


async def test_subselects_and_exists_do_not_reveal_other_rows(api_conn, tenants):
    a, b = tenants
    await set_tenant(api_conn, a)
    row = (
        await api_conn.execute(
            text(
                "SELECT "
                "(SELECT count(*) FROM categories WHERE id IN (SELECT id FROM categories)) AS nested, "
                "EXISTS (SELECT 1 FROM categories WHERE tenant_id = :b) AS sees_b, "
                "(SELECT count(*) FROM categories WHERE tenant_id <> :a) AS not_a"
            ),
            {"a": a, "b": b},
        )
    ).one()
    assert (row.nested, row.sees_b, row.not_a) == (2, False, 0)


# ---------------------------------------------------------------- acesso por id (IDOR)


async def test_guessing_the_id_of_another_tenants_row_finds_nothing(
    api_conn, tenants, category_ids, session
):
    a, b = tenants
    other = category_ids["Salgados"]  # categoria do tenant B
    await set_tenant(api_conn, a)

    seen = await api_conn.execute(text("SELECT id FROM categories WHERE id = :i"), {"i": other})
    assert seen.first() is None
    upd = await api_conn.execute(
        text("UPDATE categories SET name = 'hack' WHERE id = :i"), {"i": other}
    )
    assert upd.rowcount == 0
    gone = await api_conn.execute(text("DELETE FROM categories WHERE id = :i"), {"i": other})
    assert gone.rowcount == 0

    assert await owner_name(session, b, other) == "Salgados"  # intacta


@pytest.mark.parametrize(
    "statement",
    [
        "INSERT INTO categories (id, tenant_id, name) VALUES (:i, :a, 'x')",
        (
            "INSERT INTO categories (id, tenant_id, name) VALUES (:i, :a, 'x') "
            "ON CONFLICT (id) DO UPDATE SET name = 'hack'"
        ),
    ],
    ids=["id-duplicado", "upsert-sobre-linha-de-outro-tenant"],
)
async def test_reusing_the_id_of_another_tenants_row_fails_and_changes_nothing(
    api_conn, tenants, category_ids, session, statement
):
    a, b = tenants
    other = category_ids["Salgados"]
    await set_tenant(api_conn, a)

    with pytest.raises(DBAPIError):
        await api_conn.execute(text(statement), {"i": other, "a": a})
    await api_conn.rollback()

    assert await owner_name(session, b, other) == "Salgados"


async def test_same_name_in_two_tenants_is_allowed(api_conn, tenants):
    """A unicidade é por tenant: criar 'Salgados' em A (B já tem) não colide nem revela nada."""
    a, _ = tenants
    await set_tenant(api_conn, a)
    await api_conn.execute(text("INSERT INTO categories (name) VALUES ('Salgados')"))
    assert await category_names(api_conn) == ["Cafés", "Doces", "Salgados"]


async def test_orm_cannot_load_or_delete_another_tenants_row(
    api_sessionmaker, tenants, category_ids
):
    a, _ = tenants
    other = category_ids["Salgados"]
    async with api_sessionmaker() as s:
        await bind_tenant(s, a)
        assert await s.get(Category, other) is None
        result = await s.execute(delete(Category).where(Category.id == other))
        assert result.rowcount == 0


async def test_http_responses_never_contain_ids_of_another_tenant(client, tenants, category_ids):
    r = await client.get("/t/rls-test-a/categories")
    ids = {c["id"] for c in r.json()}
    assert ids == {str(category_ids["Cafés"]), str(category_ids["Doces"])}
    assert str(category_ids["Salgados"]) not in ids


# ---------------------------------------------------------------- o que o papel da API pode fazer


async def test_api_role_only_has_basic_dml_privileges(api_conn):
    """TRUNCATE ignora RLS, então o papel da API não pode tê-lo (nem REFERENCES/TRIGGER)."""
    rows = await api_conn.execute(
        text(
            "SELECT DISTINCT privilege_type FROM information_schema.table_privileges "
            "WHERE grantee = current_user AND table_schema = 'public'"
        )
    )
    assert set(rows.scalars()) <= {"SELECT", "INSERT", "UPDATE", "DELETE"}


@pytest.mark.parametrize(
    ("statement", "message"),
    [
        ("TRUNCATE categories", "permission denied"),
        ("ALTER TABLE categories DISABLE ROW LEVEL SECURITY", "must be owner"),
        ("ALTER TABLE categories NO FORCE ROW LEVEL SECURITY", "must be owner"),
        ("DROP POLICY tenant_isolation ON categories", "must be owner"),
        ("DROP FUNCTION app_tenant_id()", "must be owner"),
        (f'SET ROLE "{settings.db_user}"', "permission denied"),
    ],
    ids=["truncate", "disable-rls", "no-force", "drop-policy", "drop-function", "set-role-dono"],
)
async def test_api_role_cannot_remove_or_bypass_the_protection(api_conn, statement, message):
    with pytest.raises(DBAPIError, match=message):
        await api_conn.execute(text(statement))
