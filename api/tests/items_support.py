"""Helpers e fixture dos testes de itens: `api`, criação via API e a categoria `cafe`.

Usados por test_items_crud.py, test_items_changes.py, test_options.py e test_items_isolation.py.
"""

import pytest
from helpers import ALFA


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
