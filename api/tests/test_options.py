"""Opções (tamanhos e adicionais) dos itens."""

import asyncio

import pytest
from helpers import ALFA
from items_support import api, cafe, new_category, new_item, new_option  # noqa: F401

from app.routers import admin_items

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
