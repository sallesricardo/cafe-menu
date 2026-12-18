import uuid

import pytest
from helpers import ALFA, error_of

from app.pagination import DEFAULT_LIMIT, MAX_LIMIT


def items_url(query: str = "") -> str:
    return f"/admin/{ALFA}/items{query}"


@pytest.fixture
async def menu(client, team):
    """Duas categorias (Cafés: 4 itens, Doces: 3) = 7 itens, criados pela API."""
    owner = team["owner"]
    names = {}
    for category, items in {"Cafés": ["A1", "A2", "A3", "A4"], "Doces": ["B1", "B2", "B3"]}.items():
        c = await client.post(f"/admin/{ALFA}/categories", json={"name": category}, headers=owner)
        names[category] = [c.json()["id"]]
        for name in items:
            r = await client.post(
                items_url(),
                json={"category_id": c.json()["id"], "name": name, "price_cents": 100},
                headers=owner,
            )
            assert r.status_code == 201
    return ["A1", "A2", "A3", "A4", "B1", "B2", "B3"], names


async def get(client, team, query=""):
    r = await client.get(items_url(query), headers=team["staff"])
    assert r.status_code == 200, r.text
    return r.json()


async def test_defaults_and_response_shape(client, team, menu):
    body = await get(client, team)
    assert set(body) == {"data", "total", "limit", "offset"}
    assert (body["total"], body["limit"], body["offset"]) == (7, DEFAULT_LIMIT, 0)
    assert [i["name"] for i in body["data"]] == menu[0]


async def test_pages_cover_everything_without_repeats_or_gaps(client, team, menu):
    expected = menu[0]
    seen = []
    for offset in range(0, 8, 3):
        page = await get(client, team, f"?limit=3&offset={offset}")
        assert page["total"] == 7  # total é do conjunto, não da página
        seen += [i["name"] for i in page["data"]]
    assert seen == expected


async def test_last_page_is_partial_and_beyond_the_end_is_empty(client, team, menu):
    last = await get(client, team, "?limit=5&offset=5")
    assert [i["name"] for i in last["data"]] == ["B2", "B3"]
    beyond = await get(client, team, "?limit=5&offset=50")
    assert (beyond["data"], beyond["total"]) == ([], 7)


async def test_total_respects_the_category_filter(client, team, menu):
    cafes = menu[1]["Cafés"][0]
    page = await get(client, team, f"?category_id={cafes}&limit=2")
    assert (page["total"], [i["name"] for i in page["data"]]) == (4, ["A1", "A2"])


async def test_other_cafes_do_not_count_in_the_total(client, team, menu):
    beta = await client.post(
        "/admin/cat-test-beta/categories", json={"name": "X"}, headers=team["beta_owner"]
    )
    await client.post(
        "/admin/cat-test-beta/items",
        json={"category_id": beta.json()["id"], "name": "Y", "price_cents": 1},
        headers=team["beta_owner"],
    )
    assert (await get(client, team))["total"] == 7


@pytest.mark.parametrize(
    ("query", "field"),
    [
        ("?limit=0", "query.limit"),
        (f"?limit={MAX_LIMIT + 1}", "query.limit"),
        ("?limit=abc", "query.limit"),
        ("?offset=-1", "query.offset"),
        ("?offset=100001", "query.offset"),
    ],
)
async def test_invalid_pagination_params_are_422(client, team, menu, query, field):
    r = await client.get(items_url(query), headers=team["staff"])
    assert r.status_code == 422
    assert [f["field"] for f in error_of(r)["fields"]] == [field]


async def test_max_limit_is_accepted(client, team, menu):
    assert (await get(client, team, f"?limit={MAX_LIMIT}"))["limit"] == MAX_LIMIT


async def test_unknown_category_filter_returns_an_empty_page(client, team, menu):
    page = await get(client, team, f"?category_id={uuid.uuid4()}")
    assert (page["data"], page["total"]) == ([], 0)
