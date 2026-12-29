"""Itens: alterar, mover entre categorias, excluir e reordenar."""

import uuid

from helpers import ALFA, owner_sql
from items_support import api, cafe, new_category, new_item, new_option  # noqa: F401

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
