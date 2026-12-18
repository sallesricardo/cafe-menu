import asyncio
import uuid

import pytest
from helpers import cookie, login_token, owner_sql, register

from app.config import settings
from app.services.tenants import RESERVED_SLUGS, slug_candidates, slugify


def new_email(tag: str = "a") -> str:
    return f"tenant-test-{tag}-{uuid.uuid4().hex[:6]}@example.com"


@pytest.fixture(autouse=True)
async def clean():
    async def delete():
        await owner_sql("DELETE FROM tenants WHERE slug LIKE 'tenant-test-%'")
        await owner_sql("DELETE FROM users WHERE email LIKE 'tenant-test-%'")

    await delete()
    yield
    await delete()


async def logged_in(client, tag: str = "a") -> tuple[str, dict[str, str]]:
    email = new_email(tag)
    assert (await register(client, email)).status_code == 201
    return email, cookie(await login_token(client, email))


# ------------------------------------------------------------------ slugify (sem banco)


@pytest.mark.parametrize(
    ("name", "slug"),
    [
        ("Café São João", "cafe-sao-joao"),
        ("  Padaria   do Zé!!  ", "padaria-do-ze"),
        ("Pão & Cia.", "pao-cia"),
        ("Café 9", "cafe-9"),
        ("A", "cafeteria"),
        ("☕☕", "cafeteria"),
    ],
)
def test_slugify(name, slug):
    assert slugify(name) == slug


def test_slugify_respects_the_length_limit_without_trailing_hyphen():
    slug = slugify("a" * 62 + " bbbb")
    assert len(slug) <= 63 and not slug.endswith("-")


def test_slug_candidates_fit_the_limit_and_skip_reserved_words():
    assert all(len(c) <= 63 for c in slug_candidates("x" * 63))
    assert slug_candidates("admin")[0] == "admin-2"
    assert "admin" in RESERVED_SLUGS


# ------------------------------------------------------------------ POST /tenants


async def test_create_tenant_requires_login(client):
    r = await client.post("/tenants", json={"name": "Tenant Test Sem Login"})
    assert r.status_code == 401


async def test_create_tenant_makes_the_user_owner(client):
    email, auth = await logged_in(client)

    r = await client.post("/tenants", json={"name": "Tenant Test Café São João"}, headers=auth)

    assert r.status_code == 201
    body = r.json()
    assert (body["slug"], body["name"], body["role"]) == (
        "tenant-test-cafe-sao-joao",
        "Tenant Test Café São João",
        "owner",
    )
    me = await client.get("/auth/me", headers=auth)
    assert [m["slug"] for m in me.json()["memberships"]] == ["tenant-test-cafe-sao-joao"]
    (row,) = await owner_sql(
        "SELECT m.role FROM memberships m JOIN users u ON u.id = m.user_id "
        "WHERE u.email = :e AND m.tenant_id = :t",
        e=email,
        t=uuid.UUID(body["tenant_id"]),
    )
    assert row.role == "owner"


async def test_new_tenant_is_served_by_the_public_menu_route(client):
    _, auth = await logged_in(client)
    r = await client.post("/tenants", json={"name": "Tenant Test Vazia"}, headers=auth)
    slug = r.json()["slug"]

    menu = await client.get(f"/t/{slug}/categories")
    assert menu.status_code == 200
    assert menu.json() == []


async def test_explicit_slug_is_used_and_duplicates_are_409(client):
    _, auth1 = await logged_in(client, "1")
    _, auth2 = await logged_in(client, "2")
    payload = {"name": "Qualquer Nome", "slug": "tenant-test-meu-slug"}

    first = await client.post("/tenants", json=payload, headers=auth1)
    second = await client.post("/tenants", json=payload, headers=auth2)

    assert (first.status_code, first.json()["slug"]) == (201, "tenant-test-meu-slug")
    assert second.status_code == 409


async def test_generated_slug_gets_a_numeric_suffix_on_collision(client):
    _, auth1 = await logged_in(client, "1")
    _, auth2 = await logged_in(client, "2")

    one = await client.post("/tenants", json={"name": "Tenant Test Igual"}, headers=auth1)
    two = await client.post("/tenants", json={"name": "Tenant Test Igual"}, headers=auth2)

    assert one.json()["slug"] == "tenant-test-igual"
    assert two.json()["slug"] == "tenant-test-igual-2"


@pytest.mark.parametrize(
    "slug",
    [
        "ab",
        "Maiusculas",
        "com espaco",
        "-comeca",
        "termina-",
        "dois--hifens",
        "x" * 64,
        "admin",
        "api",
    ],
)
async def test_invalid_or_reserved_slug_is_422(client, slug):
    _, auth = await logged_in(client)
    r = await client.post("/tenants", json={"name": "Tenant Test X", "slug": slug}, headers=auth)
    assert r.status_code == 422


@pytest.mark.parametrize("name", ["", " ", "x", "y" * 81])
async def test_invalid_name_is_422(client, name):
    _, auth = await logged_in(client)
    r = await client.post("/tenants", json={"name": name}, headers=auth)
    assert r.status_code == 422


async def test_owner_limit_is_enforced(client, monkeypatch):
    monkeypatch.setattr(settings, "max_owned_tenants", 2)
    _, auth = await logged_in(client)

    codes = []
    for i in range(3):
        r = await client.post("/tenants", json={"name": f"Tenant Test Limite {i}"}, headers=auth)
        codes.append(r.status_code)

    assert codes == [201, 201, 403]
    me = await client.get("/auth/me", headers=auth)
    assert len(me.json()["memberships"]) == 2


async def test_limit_is_per_user(client, monkeypatch):
    monkeypatch.setattr(settings, "max_owned_tenants", 1)
    _, auth1 = await logged_in(client, "1")
    _, auth2 = await logged_in(client, "2")

    a = await client.post("/tenants", json={"name": "Tenant Test Um"}, headers=auth1)
    b = await client.post("/tenants", json={"name": "Tenant Test Dois"}, headers=auth2)

    assert (a.status_code, b.status_code) == (201, 201)


async def test_users_only_see_their_own_tenants(client):
    _, auth1 = await logged_in(client, "1")
    _, auth2 = await logged_in(client, "2")
    await client.post("/tenants", json={"name": "Tenant Test Da Ana"}, headers=auth1)
    await client.post("/tenants", json={"name": "Tenant Test Do Bruno"}, headers=auth2)

    me1 = (await client.get("/auth/me", headers=auth1)).json()["memberships"]
    me2 = (await client.get("/auth/me", headers=auth2)).json()["memberships"]

    assert [m["slug"] for m in me1] == ["tenant-test-da-ana"]
    assert [m["slug"] for m in me2] == ["tenant-test-do-bruno"]


async def test_concurrent_requests_for_the_same_slug_yield_one_winner(client):
    _, auth1 = await logged_in(client, "1")
    _, auth2 = await logged_in(client, "2")
    payload = {"name": "Tenant Test Corrida", "slug": "tenant-test-corrida"}

    r1, r2 = await asyncio.gather(
        client.post("/tenants", json=payload, headers=auth1),
        client.post("/tenants", json=payload, headers=auth2),
    )

    assert sorted([r1.status_code, r2.status_code]) == [201, 409]
    (count,) = await owner_sql(
        "SELECT count(*) AS n FROM tenants WHERE slug = 'tenant-test-corrida'"
    )
    assert count.n == 1


async def test_concurrent_generated_slugs_never_collide(client):
    auths = [(await logged_in(client, str(i)))[1] for i in range(4)]

    responses = await asyncio.gather(
        *(
            client.post("/tenants", json={"name": "Tenant Test Mesmo Nome"}, headers=a)
            for a in auths
        )
    )

    assert all(r.status_code == 201 for r in responses)
    assert len({r.json()["slug"] for r in responses}) == 4


# ------------------------------------------------------------------ cadastro com cafeteria


async def test_register_can_create_the_first_cafe(client):
    email = new_email()
    r = await register(client, email, cafe_name="Tenant Test Primeira")

    assert r.status_code == 201
    body = r.json()
    assert body["tenant"]["slug"] == "tenant-test-primeira"
    assert body["tenant"]["role"] == "owner"

    me = await client.get("/auth/me", headers=cookie(await login_token(client, email)))
    assert [m["role"] for m in me.json()["memberships"]] == ["owner"]


async def test_register_without_cafe_still_works(client):
    r = await register(client, new_email())
    assert r.status_code == 201
    assert r.json()["tenant"] is None


async def test_register_is_atomic_when_the_slug_is_taken(client):
    _, auth = await logged_in(client, "dono")
    await client.post("/tenants", json={"name": "Tenant Test Ocupada"}, headers=auth)

    email = new_email("novo")
    r = await register(client, email, cafe_name="Qualquer", cafe_slug="tenant-test-ocupada")

    assert r.status_code == 409
    rows = await owner_sql("SELECT 1 FROM users WHERE email = :e", e=email)
    assert rows == []  # o usuário também não foi criado


async def test_register_with_reserved_slug_creates_nothing(client):
    email = new_email()
    r = await register(client, email, cafe_name="Qualquer", cafe_slug="admin")
    assert r.status_code == 422
    assert await owner_sql("SELECT 1 FROM users WHERE email = :e", e=email) == []


async def test_register_slug_without_name_is_422(client):
    r = await register(client, new_email(), cafe_slug="tenant-test-sem-nome")
    assert r.status_code == 422


async def test_generated_slug_gives_up_with_a_clear_error_when_all_candidates_are_taken(client):
    base = "tenant-test-lotado"
    taken = [base, *(f"{base}-{n}" for n in range(2, 12))]  # os 11 candidatos possíveis
    values = ", ".join(f"('{slug}', 'Ocupado')" for slug in taken)
    await owner_sql(f"INSERT INTO tenants (slug, name) VALUES {values}")
    _, auth = await logged_in(client)

    r = await client.post("/tenants", json={"name": "Tenant Test Lotado"}, headers=auth)

    assert r.status_code == 409
    assert r.json()["error"]["code"] == "slug_unavailable"
    # informando um slug próprio, o usuário consegue contornar
    ok = await client.post(
        "/tenants",
        json={"name": "Tenant Test Lotado", "slug": "tenant-test-lotado-novo"},
        headers=auth,
    )
    assert ok.status_code == 201
