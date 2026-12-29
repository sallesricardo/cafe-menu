"""Itens: permissões por papel, criação, validação e listagem."""

import uuid

import pytest
from helpers import ALFA, BETA
from items_support import api, cafe, new_category, new_item, new_option  # noqa: F401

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
