"""Itens e opções (tamanhos e adicionais) do painel.

Usa a fixture `team` (conftest): dono e admin gerenciam, equipe só lê, quem não tem vínculo
recebe 404. A cafeteria Beta serve para tentar atravessar o isolamento.
"""

import asyncio
import uuid

import pytest
from helpers import ALFA, BETA, _with_tenant, owner_sql
from sqlalchemy.exc import DBAPIError

from app.routers import admin_items


def api(slug: str, suffix: str) -> str:
    return f"/admin/{slug}{suffix}"


async def new_category(client, headers, name="Cafés", slug=ALFA) -> dict:
    r = await client.post(api(slug, "/categories"), json={"name": name}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


async def new_item(client, headers, category_id, name="Espresso", price=800, slug=ALFA, **extra):
    body = {"category_id": category_id, "name": name, "price_cents": price, **extra}
    r = await client.post(api(slug, "/items"), json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


async def new_option(client, headers, item_id, kind="size", name="Grande", price=300, slug=ALFA):
    body = {"kind": kind, "name": name, "price_cents": price}
    r = await client.post(api(slug, f"/items/{item_id}/options"), json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
async def cafe(client, team):
    """Uma categoria 'Cafés' na cafeteria Alfa."""
    return await new_category(client, team["owner"])


# ------------------------------------------------------------------ permissões


async def test_every_item_route_requires_login(client, team, cafe):
    some = uuid.uuid4()
    calls = [
        ("get", "/items", None),
        ("post", "/items", {"category_id": cafe["id"], "name": "X", "price_cents": 1}),
        ("get", f"/items/{some}", None),
        ("patch", f"/items/{some}", {"name": "X"}),
        ("delete", f"/items/{some}", None),
        ("put", f"/categories/{cafe['id']}/items/order", {"ids": []}),
        ("post", f"/items/{some}/options", {"kind": "size", "name": "X"}),
        ("patch", f"/items/{some}/options/{some}", {"name": "X"}),
        ("delete", f"/items/{some}/options/{some}", None),
    ]
    for method, suffix, body in calls:
        r = await client.request(method, api(ALFA, suffix), json=body)
        assert r.status_code == 401, (method, suffix)


async def test_non_members_get_404_everywhere(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    some = uuid.uuid4()
    calls = [
        ("get", "/items", None),
        ("get", f"/items/{item['id']}", None),
        ("post", "/items", {"category_id": cafe["id"], "name": "X", "price_cents": 1}),
        ("patch", f"/items/{item['id']}", {"name": "X"}),
        ("delete", f"/items/{item['id']}", None),
        ("post", f"/items/{item['id']}/options", {"kind": "size", "name": "X"}),
        ("patch", f"/items/{item['id']}/options/{some}", {"name": "X"}),
    ]
    for method, suffix, body in calls:
        r = await client.request(method, api(ALFA, suffix), json=body, headers=team["outsider"])
        assert r.status_code == 404, (method, suffix)


async def test_staff_can_read_but_not_write(client, team, cafe):
    staff = team["staff"]
    item = await new_item(client, team["owner"], cafe["id"])
    option = await new_option(client, team["owner"], item["id"])

    assert (await client.get(api(ALFA, "/items"), headers=staff)).status_code == 200
    assert (await client.get(api(ALFA, f"/items/{item['id']}"), headers=staff)).status_code == 200

    writes = [
        ("post", "/items", {"category_id": cafe["id"], "name": "Novo", "price_cents": 1}),
        ("patch", f"/items/{item['id']}", {"name": "Outro"}),
        ("delete", f"/items/{item['id']}", None),
        ("put", f"/categories/{cafe['id']}/items/order", {"ids": [item["id"]]}),
        ("post", f"/items/{item['id']}/options", {"kind": "addon", "name": "Leite"}),
        ("patch", f"/items/{item['id']}/options/{option['id']}", {"name": "Outro"}),
        ("delete", f"/items/{item['id']}/options/{option['id']}", None),
    ]
    for method, suffix, body in writes:
        r = await client.request(method, api(ALFA, suffix), json=body, headers=staff)
        assert r.status_code == 403, (method, suffix)


async def test_admin_can_manage_items(client, team, cafe):
    item = await new_item(client, team["admin"], cafe["id"], "Cappuccino", 1200)
    r = await client.patch(
        api(ALFA, f"/items/{item['id']}"), json={"price_cents": 1300}, headers=team["admin"]
    )
    assert (r.status_code, r.json()["price_cents"]) == (200, 1300)


# ------------------------------------------------------------------ criar e validar itens


async def test_create_item(client, team, cafe):
    item = await new_item(
        client, team["owner"], cafe["id"], "  Espresso  ", 800, description="  Curto e forte  "
    )

    assert item["name"] == "Espresso"
    assert item["description"] == "Curto e forte"
    assert (item["price_cents"], item["position"], item["options"]) == (800, 0, [])
    assert item["category_id"] == cafe["id"]


async def test_new_items_go_to_the_end_of_their_category(client, team, cafe):
    items = [await new_item(client, team["owner"], cafe["id"], n) for n in ("A1", "B2", "C3")]
    assert [i["position"] for i in items] == [0, 1, 2]


async def test_blank_description_becomes_null_and_price_zero_is_allowed(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"], "Água", 0, description="   ")
    assert (item["description"], item["price_cents"]) == (None, 0)


@pytest.mark.parametrize(
    "overrides",
    [
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 81},
        {"price_cents": -1},
        {"price_cents": 10_000_001},
        {"price_cents": 12.5},
        {"price_cents": "800"},
        {"price_cents": True},
        {"price_cents": None},
        {"description": "d" * 501},
        {"category_id": "nao-e-uuid"},
    ],
    ids=lambda o: str(o)[:40],
)
async def test_invalid_item_payloads_are_422(client, team, cafe, overrides):
    body = {"category_id": cafe["id"], "name": "Item", "price_cents": 500, **overrides}
    r = await client.post(api(ALFA, "/items"), json=body, headers=team["owner"])
    assert r.status_code == 422


async def test_unknown_category_is_404(client, team, cafe):
    body = {"category_id": str(uuid.uuid4()), "name": "Item", "price_cents": 500}
    r = await client.post(api(ALFA, "/items"), json=body, headers=team["owner"])
    assert r.status_code == 404


async def test_duplicate_name_in_the_same_category_is_409_ignoring_case(client, team, cafe):
    await new_item(client, team["owner"], cafe["id"], "Espresso")
    for dup in ("Espresso", "espresso", "  ESPRESSO "):
        body = {"category_id": cafe["id"], "name": dup, "price_cents": 100}
        r = await client.post(api(ALFA, "/items"), json=body, headers=team["owner"])
        assert r.status_code == 409, dup


async def test_same_name_is_fine_in_another_category_or_cafe(client, team, cafe):
    doces = await new_category(client, team["owner"], "Doces")
    beta_cat = await new_category(client, team["beta_owner"], "Cafés", BETA)
    await new_item(client, team["owner"], cafe["id"], "Especial")
    await new_item(client, team["owner"], doces["id"], "Especial")
    await new_item(client, team["beta_owner"], beta_cat["id"], "Especial", slug=BETA)


# ------------------------------------------------------------------ listar e consultar


async def test_list_orders_by_category_then_item_position_and_filters_by_category(
    client, team, cafe
):
    doces = await new_category(client, team["owner"], "Doces")
    a = await new_item(client, team["owner"], doces["id"], "Brigadeiro")
    b = await new_item(client, team["owner"], cafe["id"], "Espresso")
    c = await new_item(client, team["owner"], cafe["id"], "Latte")

    everything = await client.get(api(ALFA, "/items"), headers=team["staff"])
    in_cafe = await client.get(api(ALFA, f"/items?category_id={cafe['id']}"), headers=team["staff"])

    # Cafés (posição 0) vem antes de Doces (posição 1)
    assert [i["id"] for i in everything.json()["data"]] == [b["id"], c["id"], a["id"]]
    assert [i["id"] for i in in_cafe.json()["data"]] == [b["id"], c["id"]]


async def test_get_one_item_with_options_sorted_sizes_first(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"], "Latte", 1000)
    await new_option(client, team["owner"], item["id"], "addon", "Chantilly", 200)
    await new_option(client, team["owner"], item["id"], "size", "Grande", 400)
    await new_option(client, team["owner"], item["id"], "size", "Pequeno", 0)

    r = await client.get(api(ALFA, f"/items/{item['id']}"), headers=team["staff"])

    assert [(o["kind"], o["name"]) for o in r.json()["options"]] == [
        ("size", "Grande"),
        ("size", "Pequeno"),
        ("addon", "Chantilly"),
    ]


async def test_unknown_item_is_404(client, team, cafe):
    r = await client.get(api(ALFA, f"/items/{uuid.uuid4()}"), headers=team["owner"])
    assert r.status_code == 404


# ------------------------------------------------------------------ alterar


async def test_patch_is_partial(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"], "Latte", 1000, description="Com leite")

    r = await client.patch(
        api(ALFA, f"/items/{item['id']}"), json={"price_cents": 1100}, headers=team["owner"]
    )

    body = r.json()
    assert (body["name"], body["description"], body["price_cents"]) == ("Latte", "Com leite", 1100)


async def test_patch_null_clears_the_description_but_not_required_fields(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"], "Latte", 1000, description="Com leite")
    url = api(ALFA, f"/items/{item['id']}")

    cleared = await client.patch(url, json={"description": None}, headers=team["owner"])
    assert cleared.json()["description"] is None
    for field in ("name", "price_cents", "category_id"):
        r = await client.patch(url, json={field: None}, headers=team["owner"])
        assert r.status_code == 422, field


async def test_patch_rename_conflict_is_409(client, team, cafe):
    await new_item(client, team["owner"], cafe["id"], "Espresso")
    other = await new_item(client, team["owner"], cafe["id"], "Latte")
    r = await client.patch(
        api(ALFA, f"/items/{other['id']}"), json={"name": "espresso"}, headers=team["owner"]
    )
    assert r.status_code == 409


async def test_move_item_to_another_category_goes_to_the_end_there(client, team, cafe):
    doces = await new_category(client, team["owner"], "Doces")
    await new_item(client, team["owner"], doces["id"], "Brigadeiro")
    item = await new_item(client, team["owner"], cafe["id"], "Cookie")

    r = await client.patch(
        api(ALFA, f"/items/{item['id']}"), json={"category_id": doces["id"]}, headers=team["owner"]
    )

    assert (r.status_code, r.json()["category_id"], r.json()["position"]) == (200, doces["id"], 1)


async def test_move_to_a_category_with_the_same_item_name_is_409(client, team, cafe):
    doces = await new_category(client, team["owner"], "Doces")
    await new_item(client, team["owner"], doces["id"], "Especial")
    item = await new_item(client, team["owner"], cafe["id"], "Especial")
    r = await client.patch(
        api(ALFA, f"/items/{item['id']}"), json={"category_id": doces["id"]}, headers=team["owner"]
    )
    assert r.status_code == 409


async def test_move_to_unknown_category_is_404(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    r = await client.patch(
        api(ALFA, f"/items/{item['id']}"),
        json={"category_id": str(uuid.uuid4())},
        headers=team["owner"],
    )
    assert r.status_code == 404


# ------------------------------------------------------------------ excluir


async def test_delete_item_removes_its_options(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    await new_option(client, team["owner"], item["id"], "size", "Grande")
    await new_option(client, team["owner"], item["id"], "addon", "Leite")

    r = await client.delete(api(ALFA, f"/items/{item['id']}"), headers=team["owner"])

    assert r.status_code == 204
    assert (
        await client.get(api(ALFA, f"/items/{item['id']}"), headers=team["owner"])
    ).status_code == 404
    (row,) = await owner_sql(
        "SELECT count(*) AS n FROM item_options WHERE item_id = :i", i=uuid.UUID(item["id"])
    )
    assert row.n == 0


async def test_category_with_items_cannot_be_deleted_until_emptied(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    url = api(ALFA, f"/categories/{cafe['id']}")

    blocked = await client.delete(url, headers=team["owner"])
    assert blocked.status_code == 409

    await client.delete(api(ALFA, f"/items/{item['id']}"), headers=team["owner"])
    assert (await client.delete(url, headers=team["owner"])).status_code == 204


async def test_deleting_a_tenant_removes_categories_items_and_options(client, team, cafe):
    """A FK de items para categories não pode impedir a exclusão do tenant inteiro."""
    item = await new_item(client, team["owner"], cafe["id"])
    await new_option(client, team["owner"], item["id"])

    await owner_sql("DELETE FROM tenants WHERE slug = :s", s=ALFA)

    for table in ("categories", "items", "item_options"):
        (row,) = await owner_sql(
            f"SELECT count(*) AS n FROM {table} WHERE tenant_id = :t", t=team["alfa_id"]
        )
        assert row.n == 0, table


# ------------------------------------------------------------------ ordenar


async def test_reorder_items_inside_a_category(client, team, cafe):
    ids = [(await new_item(client, team["owner"], cafe["id"], n))["id"] for n in ("A1", "B2", "C3")]

    r = await client.put(
        api(ALFA, f"/categories/{cafe['id']}/items/order"),
        json={"ids": ids[::-1]},
        headers=team["admin"],
    )

    assert [(i["name"], i["position"]) for i in r.json()] == [("C3", 0), ("B2", 1), ("A1", 2)]
    listed = await client.get(api(ALFA, f"/items?category_id={cafe['id']}"), headers=team["staff"])
    assert [i["name"] for i in listed.json()["data"]] == ["C3", "B2", "A1"]


async def test_reorder_requires_all_items_of_that_category_only(client, team, cafe):
    doces = await new_category(client, team["owner"], "Doces")
    mine = [(await new_item(client, team["owner"], cafe["id"], n))["id"] for n in ("A1", "B2")]
    other = (await new_item(client, team["owner"], doces["id"], "Brigadeiro"))["id"]
    url = api(ALFA, f"/categories/{cafe['id']}/items/order")

    cases = {
        "faltando": mine[:1],
        "repetido": [mine[0], mine[0], mine[1]],
        "de-outra-categoria": [*mine, other],
        "inexistente": [*mine, str(uuid.uuid4())],
        "vazio": [],
    }
    for label, ids in cases.items():
        r = await client.put(url, json={"ids": ids}, headers=team["owner"])
        assert r.status_code == 422, label


# ------------------------------------------------------------------ opções


async def test_option_lifecycle(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"], "Latte", 1000)
    base = api(ALFA, f"/items/{item['id']}/options")

    size = await new_option(client, team["owner"], item["id"], "size", "  Médio ", 200)
    assert (size["name"], size["kind"], size["price_cents"], size["position"]) == (
        "Médio",
        "size",
        200,
        0,
    )

    patched = await client.patch(
        f"{base}/{size['id']}",
        json={"price_cents": 250, "name": "Médio 300ml"},
        headers=team["admin"],
    )
    assert (patched.json()["name"], patched.json()["price_cents"]) == ("Médio 300ml", 250)

    assert (await client.delete(f"{base}/{size['id']}", headers=team["owner"])).status_code == 204
    assert (await client.delete(f"{base}/{size['id']}", headers=team["owner"])).status_code == 404
    final = await client.get(api(ALFA, f"/items/{item['id']}"), headers=team["owner"])
    assert final.json()["options"] == []


async def test_option_positions_are_per_kind(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    a = await new_option(client, team["owner"], item["id"], "size", "P", 0)
    b = await new_option(client, team["owner"], item["id"], "size", "M", 100)
    c = await new_option(client, team["owner"], item["id"], "addon", "Leite", 50)
    assert (a["position"], b["position"], c["position"]) == (0, 1, 0)


async def test_option_name_must_be_unique_per_item_and_kind(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    await new_option(client, team["owner"], item["id"], "size", "Grande")
    url = api(ALFA, f"/items/{item['id']}/options")

    dup = await client.post(url, json={"kind": "size", "name": "GRANDE"}, headers=team["owner"])
    other_kind = await client.post(
        url, json={"kind": "addon", "name": "Grande"}, headers=team["owner"]
    )

    assert (dup.status_code, other_kind.status_code) == (409, 201)


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "tamanho", "name": "X"},
        {"kind": "size", "name": ""},
        {"kind": "size", "name": "x" * 61},
        {"kind": "size", "name": "X", "price_cents": -1},
        {"kind": "size", "name": "X", "price_cents": 1.5},
        {"name": "X"},
    ],
    ids=lambda b: str(b)[:40],
)
async def test_invalid_option_payloads_are_422(client, team, cafe, body):
    item = await new_item(client, team["owner"], cafe["id"])
    r = await client.post(
        api(ALFA, f"/items/{item['id']}/options"), json=body, headers=team["owner"]
    )
    assert r.status_code == 422


async def test_option_update_cannot_change_kind_or_null_required_fields(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    option = await new_option(client, team["owner"], item["id"])
    url = api(ALFA, f"/items/{item['id']}/options/{option['id']}")

    kind = await client.patch(url, json={"kind": "addon"}, headers=team["owner"])
    assert kind.status_code == 200 and kind.json()["kind"] == "size"  # campo ignorado
    for field in ("name", "price_cents"):
        r = await client.patch(url, json={field: None}, headers=team["owner"])
        assert r.status_code == 422, field


async def test_option_must_belong_to_the_item_in_the_url(client, team, cafe):
    one = await new_item(client, team["owner"], cafe["id"], "Um")
    two = await new_item(client, team["owner"], cafe["id"], "Dois")
    option_of_two = await new_option(client, team["owner"], two["id"])

    wrong = api(ALFA, f"/items/{one['id']}/options/{option_of_two['id']}")
    assert (await client.patch(wrong, json={"name": "X"}, headers=team["owner"])).status_code == 404
    assert (await client.delete(wrong, headers=team["owner"])).status_code == 404


async def test_option_limit_per_item(client, team, cafe, monkeypatch):
    monkeypatch.setattr(admin_items, "MAX_OPTIONS_PER_ITEM", 2)
    item = await new_item(client, team["owner"], cafe["id"])
    codes = []
    for i in range(3):
        r = await client.post(
            api(ALFA, f"/items/{item['id']}/options"),
            json={"kind": "addon", "name": f"Op {i}"},
            headers=team["owner"],
        )
        codes.append(r.status_code)
    assert codes == [201, 201, 409]


async def test_concurrent_duplicate_options_yield_one_winner(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    url = api(ALFA, f"/items/{item['id']}/options")
    responses = await asyncio.gather(
        *(
            client.post(url, json={"kind": "addon", "name": "Leite"}, headers=team["owner"])
            for _ in range(4)
        )
    )
    assert sorted(r.status_code for r in responses) == [201, 409, 409, 409]


# ------------------------------------------------------------------ isolamento entre cafeterias


async def test_items_of_another_cafe_do_not_exist_under_my_slug(client, team, cafe):
    beta_cat = await new_category(client, team["beta_owner"], "Salgados", BETA)
    theirs = await new_item(client, team["beta_owner"], beta_cat["id"], "Coxinha", 700, slug=BETA)
    their_opt = await new_option(client, team["beta_owner"], theirs["id"], slug=BETA)
    owner = team["owner"]

    assert (await client.get(api(ALFA, f"/items/{theirs['id']}"), headers=owner)).status_code == 404
    patch = await client.patch(
        api(ALFA, f"/items/{theirs['id']}"), json={"name": "Invadido"}, headers=owner
    )
    assert patch.status_code == 404
    assert (
        await client.delete(api(ALFA, f"/items/{theirs['id']}"), headers=owner)
    ).status_code == 404
    opt_patch = await client.patch(
        api(ALFA, f"/items/{theirs['id']}/options/{their_opt['id']}"),
        json={"name": "X"},
        headers=owner,
    )
    assert opt_patch.status_code == 404
    add = await client.post(
        api(ALFA, f"/items/{theirs['id']}/options"),
        json={"kind": "size", "name": "X"},
        headers=owner,
    )
    assert add.status_code == 404

    # criar item na MINHA cafeteria apontando para a categoria da Beta
    cross = await client.post(
        api(ALFA, "/items"),
        json={"category_id": beta_cat["id"], "name": "X", "price_cents": 1},
        headers=owner,
    )
    assert cross.status_code == 404
    # mover um item meu para a categoria da Beta
    mine = await new_item(client, owner, cafe["id"], "Meu")
    move = await client.patch(
        api(ALFA, f"/items/{mine['id']}"), json={"category_id": beta_cat["id"]}, headers=owner
    )
    assert move.status_code == 404
    # reordenar a categoria da Beta pela minha URL
    reorder = await client.put(
        api(ALFA, f"/categories/{beta_cat['id']}/items/order"),
        json={"ids": [theirs["id"]]},
        headers=owner,
    )
    assert reorder.status_code == 404

    intact = await client.get(api(BETA, f"/items/{theirs['id']}"), headers=team["beta_owner"])
    assert (intact.status_code, intact.json()["name"], len(intact.json()["options"])) == (
        200,
        "Coxinha",
        1,
    )


async def test_listing_never_includes_another_cafes_items(client, team, cafe):
    beta_cat = await new_category(client, team["beta_owner"], "Salgados", BETA)
    await new_item(client, team["beta_owner"], beta_cat["id"], "Coxinha", slug=BETA)
    await new_item(client, team["owner"], cafe["id"], "Espresso")

    alfa = await client.get(api(ALFA, "/items"), headers=team["owner"])
    assert [i["name"] for i in alfa.json()["data"]] == ["Espresso"]


# ------------------------------------------------------------------ garantias do banco


async def test_database_rejects_an_item_pointing_to_another_tenants_category(client, team, cafe):
    """Mesmo ignorando a API, a FK composta impede referências entre cafeterias (a checagem de FK não passa pelo RLS)."""
    sql = (
        "INSERT INTO items (tenant_id, category_id, name, price_cents) "
        "VALUES (:t, :c, 'Infiltrado', 100)"
    )
    with pytest.raises(DBAPIError, match="foreign key"):
        await _with_tenant(team["beta_id"], sql, t=team["beta_id"], c=uuid.UUID(cafe["id"]))


async def test_database_rejects_an_option_pointing_to_another_tenants_item(client, team, cafe):
    item = await new_item(client, team["owner"], cafe["id"])
    sql = (
        "INSERT INTO item_options (tenant_id, item_id, kind, name) "
        "VALUES (:t, :i, 'size', 'Infiltrada')"
    )
    with pytest.raises(DBAPIError, match="foreign key"):
        await _with_tenant(team["beta_id"], sql, t=team["beta_id"], i=uuid.UUID(item["id"]))
