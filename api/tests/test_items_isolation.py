"""Itens e opções: isolamento entre cafeterias e garantias do banco."""

import uuid

import pytest
from helpers import ALFA, BETA, _with_tenant
from items_support import api, cafe, new_category, new_item, new_option  # noqa: F401
from sqlalchemy.exc import DBAPIError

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
