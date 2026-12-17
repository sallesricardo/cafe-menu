"""CRUD de categorias do painel: /admin/{slug}/categories.

Quatro pessoas: dono e admin (gerenciam), equipe (só lê) e alguém sem vínculo. Duas cafeterias:
Alfa (a dos testes) e Beta (para tentar atravessar o isolamento).
"""

import asyncio
import uuid

import pytest
from helpers import add_membership, cookie, login_token, owner_sql, register, remove_membership

ALFA, BETA = "cat-test-alfa", "cat-test-beta"


def url(slug: str = ALFA, suffix: str = "") -> str:
    return f"/admin/{slug}/categories{suffix}"


async def _clean():
    await owner_sql("DELETE FROM tenants WHERE slug LIKE 'cat-test-%'")
    await owner_sql("DELETE FROM users WHERE email LIKE 'cat-test-%'")


@pytest.fixture(autouse=True)
async def clean():
    await _clean()
    yield
    await _clean()


@pytest.fixture
async def team(client):
    """Headers de login de cada papel e os ids das duas cafeterias."""

    async def signup(tag: str, **extra) -> tuple[dict, str]:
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
    return {
        "owner": owner_h,
        "admin": admin_h,
        "staff": staff_h,
        "outsider": outsider_h,
        "beta_owner": beta_h,
        "alfa_id": alfa_id,
        "admin_id": uuid.UUID(admin["id"]),
    }


async def create(client, headers, name: str, slug: str = ALFA) -> dict:
    r = await client.post(url(slug), json={"name": name}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


async def names(client, headers, slug: str = ALFA) -> list[str]:
    r = await client.get(url(slug), headers=headers)
    assert r.status_code == 200, r.text
    return [c["name"] for c in r.json()]


# ------------------------------------------------------------------ quem pode o quê


@pytest.mark.parametrize(
    ("method", "suffix", "body"),
    [
        ("get", "", None),
        ("post", "", {"name": "X"}),
        ("patch", f"/{uuid.uuid4()}", {"name": "X"}),
        ("delete", f"/{uuid.uuid4()}", None),
        ("put", "/order", {"ids": []}),
    ],
)
async def test_every_route_requires_login(client, team, method, suffix, body):
    r = await client.request(method, url(suffix=suffix), json=body)
    assert r.status_code == 401


async def test_non_members_and_unknown_slugs_get_the_same_404(client, team):
    outsider = await client.get(url(), headers=team["outsider"])
    unknown = await client.get(url("cat-test-nao-existe"), headers=team["outsider"])
    assert outsider.status_code == unknown.status_code == 404
    assert outsider.json() == unknown.json()


@pytest.mark.parametrize("method", ["post", "patch", "delete", "put"])
async def test_non_members_cannot_write(client, team, method):
    suffix = "" if method == "post" else f"/{uuid.uuid4()}" if method != "put" else "/order"
    body = (
        {"name": "X"} if method in ("post", "patch") else {"ids": []} if method == "put" else None
    )
    r = await client.request(method, url(suffix=suffix), json=body, headers=team["outsider"])
    assert r.status_code == 404


@pytest.mark.parametrize(
    ("role", "can_manage"), [("owner", True), ("admin", True), ("staff", False)]
)
async def test_role_permissions(client, team, role, can_manage):
    mine = team[role]
    category = await create(client, team["owner"], "Existente")

    assert await names(client, mine) == ["Existente"]  # todo participante lê

    attempts = {
        "criar": await client.post(url(), json={"name": f"Nova {role}"}, headers=mine),
        "renomear": await client.patch(
            url(suffix=f"/{category['id']}"), json={"name": f"Renomeada {role}"}, headers=mine
        ),
    }
    all_ids = [c["id"] for c in (await client.get(url(), headers=team["owner"])).json()]
    attempts["reordenar"] = await client.put(
        url(suffix="/order"), json={"ids": all_ids}, headers=mine
    )

    expected = (
        {"criar": 201, "renomear": 200, "reordenar": 200}
        if can_manage
        else dict.fromkeys(attempts, 403)
    )
    assert {k: v.status_code for k, v in attempts.items()} == expected

    # a exclusão por último: depois dela não sobra categoria para as outras tentativas
    deleted = await client.delete(url(suffix=f"/{category['id']}"), headers=mine)
    assert deleted.status_code == (204 if can_manage else 403)


async def test_removing_a_member_takes_effect_immediately(client, team):
    assert (await client.get(url(), headers=team["admin"])).status_code == 200

    await remove_membership(team["alfa_id"], team["admin_id"])

    # mesmo token, sem novo login: o vínculo é consultado a cada requisição
    assert (await client.get(url(), headers=team["admin"])).status_code == 404


# ------------------------------------------------------------------ criar e listar


async def test_create_appends_to_the_end_of_the_list(client, team):
    created = [await create(client, team["owner"], n) for n in ("Cafés", "Doces", "Salgados")]
    assert [c["position"] for c in created] == [0, 1, 2]
    assert await names(client, team["staff"]) == ["Cafés", "Doces", "Salgados"]


async def test_names_are_trimmed(client, team):
    created = await create(client, team["owner"], "   Bebidas   ")
    assert created["name"] == "Bebidas"


async def test_duplicate_names_are_409_ignoring_case_and_spaces(client, team):
    await create(client, team["owner"], "Doces")
    for dup in ("Doces", "doces", "DOCES", "  Doces  "):
        r = await client.post(url(), json={"name": dup}, headers=team["owner"])
        assert r.status_code == 409, dup
    assert await names(client, team["owner"]) == ["Doces"]


async def test_same_name_is_fine_in_another_cafe(client, team):
    await create(client, team["owner"], "Doces")
    await create(client, team["beta_owner"], "Doces", BETA)


@pytest.mark.parametrize("name", ["", "   ", "x" * 61])
async def test_invalid_names_are_422(client, team, name):
    r = await client.post(url(), json={"name": name}, headers=team["owner"])
    assert r.status_code == 422


async def test_concurrent_creates_with_different_names_all_succeed(client, team):
    responses = await asyncio.gather(
        *(client.post(url(), json={"name": f"Cat {i}"}, headers=team["owner"]) for i in range(6))
    )
    assert [r.status_code for r in responses] == [201] * 6
    assert len(await names(client, team["owner"])) == 6


async def test_concurrent_creates_with_the_same_name_yield_one_winner(client, team):
    responses = await asyncio.gather(
        *(client.post(url(), json={"name": "Igual"}, headers=team["owner"]) for _ in range(4))
    )
    assert sorted(r.status_code for r in responses) == [201, 409, 409, 409]
    assert await names(client, team["owner"]) == ["Igual"]


# ------------------------------------------------------------------ renomear e excluir


async def test_rename(client, team):
    category = await create(client, team["owner"], "Doces")

    r = await client.patch(
        url(suffix=f"/{category['id']}"), json={"name": "Sobremesas"}, headers=team["admin"]
    )

    assert r.status_code == 200
    assert r.json()["name"] == "Sobremesas"
    assert r.json()["position"] == category["position"]
    assert await names(client, team["owner"]) == ["Sobremesas"]


async def test_rename_only_changing_case_is_allowed(client, team):
    category = await create(client, team["owner"], "doces")
    r = await client.patch(
        url(suffix=f"/{category['id']}"), json={"name": "Doces"}, headers=team["owner"]
    )
    assert r.status_code == 200


async def test_rename_to_an_existing_name_is_409(client, team):
    await create(client, team["owner"], "Cafés")
    other = await create(client, team["owner"], "Doces")
    r = await client.patch(
        url(suffix=f"/{other['id']}"), json={"name": "cafés"}, headers=team["owner"]
    )
    assert r.status_code == 409


async def test_delete(client, team):
    category = await create(client, team["owner"], "Doces")
    assert (
        await client.delete(url(suffix=f"/{category['id']}"), headers=team["owner"])
    ).status_code == 204
    assert await names(client, team["owner"]) == []
    assert (
        await client.delete(url(suffix=f"/{category['id']}"), headers=team["owner"])
    ).status_code == 404


async def test_unknown_category_id_is_404(client, team):
    r = await client.patch(
        url(suffix=f"/{uuid.uuid4()}"), json={"name": "X"}, headers=team["owner"]
    )
    assert r.status_code == 404


# ------------------------------------------------------------------ isolamento entre cafeterias


async def test_owner_of_one_cafe_cannot_reach_another(client, team):
    await create(client, team["beta_owner"], "Segredo da Beta", BETA)
    r = await client.get(url(BETA), headers=team["owner"])
    assert r.status_code == 404


async def test_ids_of_another_cafe_do_not_exist_under_my_slug(client, team):
    """O dono da Alfa tenta mexer em uma categoria da Beta usando o próprio slug."""
    theirs = await create(client, team["beta_owner"], "Da Beta", BETA)
    await create(client, team["owner"], "Da Alfa")
    owner = team["owner"]

    patch = await client.patch(
        url(suffix=f"/{theirs['id']}"), json={"name": "Invadida"}, headers=owner
    )
    delete = await client.delete(url(suffix=f"/{theirs['id']}"), headers=owner)
    reorder = await client.put(url(suffix="/order"), json={"ids": [theirs["id"]]}, headers=owner)

    assert (patch.status_code, delete.status_code, reorder.status_code) == (404, 404, 422)
    assert await names(client, team["beta_owner"], BETA) == ["Da Beta"]  # intacta
    assert await names(client, owner) == ["Da Alfa"]


# ------------------------------------------------------------------ ordenação


async def test_reorder_changes_the_admin_list_and_the_public_menu(client, team):
    ids = [(await create(client, team["owner"], n))["id"] for n in ("Cafés", "Doces", "Salgados")]

    r = await client.put(url(suffix="/order"), json={"ids": ids[::-1]}, headers=team["admin"])

    assert r.status_code == 200
    assert [(c["name"], c["position"]) for c in r.json()] == [
        ("Salgados", 0),
        ("Doces", 1),
        ("Cafés", 2),
    ]
    assert await names(client, team["staff"]) == ["Salgados", "Doces", "Cafés"]
    public = await client.get(f"/t/{ALFA}/categories")
    assert [c["name"] for c in public.json()] == ["Salgados", "Doces", "Cafés"]


async def test_new_category_goes_after_a_reorder(client, team):
    ids = [(await create(client, team["owner"], n))["id"] for n in ("A1", "B2")]
    await client.put(url(suffix="/order"), json={"ids": ids[::-1]}, headers=team["owner"])

    await create(client, team["owner"], "C3")

    assert await names(client, team["owner"]) == ["B2", "A1", "C3"]


async def test_reorder_requires_exactly_all_categories(client, team):
    ids = [(await create(client, team["owner"], n))["id"] for n in ("A1", "B2", "C3")]
    owner = team["owner"]

    cases = {
        "faltando": ids[:2],
        "repetido": [ids[0], ids[0], ids[1], ids[2]],
        "sobrando": [*ids, str(uuid.uuid4())],
        "vazio": [],
    }
    for label, payload in cases.items():
        r = await client.put(url(suffix="/order"), json={"ids": payload}, headers=owner)
        assert r.status_code == 422, label
    assert await names(client, owner) == ["A1", "B2", "C3"]  # nada mudou
