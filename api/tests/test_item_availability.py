"""Disponibilidade (esgotado) e destaque do item. Item esgotado continua no cardápio, marcado."""

import asyncio
import uuid

import pytest
from helpers import ALFA, owner_sql

from app.config import settings
from app.main import background_tasks
from app.services import revalidate


class FakeClient:
    def __init__(self, calls):
        self.calls = calls

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, **kwargs):
        self.calls.append(kwargs["json"]["slug"])

        class R:
            status_code = 200

        return R()


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(revalidate, "make_client", lambda: FakeClient(calls))
    monkeypatch.setattr(settings, "revalidate_secret", "x" * 40)
    return calls


async def _drain():
    while background_tasks:
        await asyncio.gather(*list(background_tasks), return_exceptions=True)


async def make_item(client, headers, **extra):
    cat = (
        await client.post(
            f"/admin/{ALFA}/categories", json={"name": f"C{uuid.uuid4().hex[:6]}"}, headers=headers
        )
    ).json()
    r = await client.post(
        f"/admin/{ALFA}/items",
        json={
            "category_id": cat["id"],
            "name": f"Item {uuid.uuid4().hex[:6]}",
            "price_cents": 900,
            **extra,
        },
        headers=headers,
    )
    assert r.status_code == 201, r.text
    return r.json()


async def menu_items(client):
    return [
        i for c in (await client.get(f"/t/{ALFA}/menu")).json()["categories"] for i in c["items"]
    ]


async def test_new_items_are_available_and_not_featured_by_default(client, team):
    item = await make_item(client, team["owner"])
    assert (item["available"], item["featured"]) == (True, False)


async def test_item_can_be_created_already_featured_or_sold_out(client, team):
    item = await make_item(client, team["owner"], available=False, featured=True)
    assert (item["available"], item["featured"]) == (False, True)


async def test_marking_sold_out_keeps_the_item_on_the_menu(client, team):
    item = await make_item(client, team["owner"])
    r = await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={"available": False}, headers=team["owner"]
    )
    assert r.status_code == 200 and r.json()["available"] is False

    listed = {i["id"]: i for i in await menu_items(client)}
    assert item["id"] in listed, "esgotado não pode sumir do cardápio"
    assert listed[item["id"]]["available"] is False


async def test_featured_flag_reaches_the_menu(client, team):
    item = await make_item(client, team["owner"])
    await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={"featured": True}, headers=team["owner"]
    )
    listed = {i["id"]: i for i in await menu_items(client)}
    assert listed[item["id"]]["featured"] is True


async def test_partial_update_does_not_touch_the_other_flag(client, team):
    item = await make_item(client, team["owner"], featured=True)
    await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={"available": False}, headers=team["owner"]
    )
    listed = {i["id"]: i for i in await menu_items(client)}
    assert (listed[item["id"]]["available"], listed[item["id"]]["featured"]) == (False, True)


@pytest.mark.parametrize("field", ["available", "featured"])
async def test_flags_cannot_be_null(client, team, field):
    item = await make_item(client, team["owner"])
    r = await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={field: None}, headers=team["owner"]
    )
    assert r.status_code == 422


async def test_flags_must_be_booleans(client, team):
    item = await make_item(client, team["owner"])
    r = await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={"available": "talvez"}, headers=team["owner"]
    )
    assert r.status_code == 422


async def test_staff_cannot_change_flags(client, team):
    item = await make_item(client, team["owner"])
    r = await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={"available": False}, headers=team["staff"]
    )
    assert r.status_code == 403


async def test_items_that_existed_before_the_migration_default_to_available(client, team):
    """Linha antiga, sem as colunas novas no INSERT: o banco preenche disponível e sem destaque."""
    cat = (
        await client.post(
            f"/admin/{ALFA}/categories", json={"name": "Antiga"}, headers=team["owner"]
        )
    ).json()
    await owner_sql(
        "INSERT INTO items (tenant_id, category_id, name, price_cents) "
        "SELECT t.id, :c, 'Antiga', 100 FROM tenants t WHERE t.slug = :s",
        c=uuid.UUID(cat["id"]),
        s=ALFA,
    )
    listed = {i["name"]: i for i in await menu_items(client)}
    assert (listed["Antiga"]["available"], listed["Antiga"]["featured"]) == (True, False)


async def test_availability_change_revalidates_the_menu(client, team, sent):
    item = await make_item(client, team["owner"])
    await _drain()
    sent.clear()
    await client.patch(
        f"/admin/{ALFA}/items/{item['id']}", json={"available": False}, headers=team["owner"]
    )
    await _drain()
    assert sent == [ALFA]
