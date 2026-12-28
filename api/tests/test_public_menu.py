"""Cardápio público: GET /t/{slug}/menu. Sem login, mas só mostra a cafeteria do slug."""

from helpers import ALFA, BETA

from app.config import settings


async def build_menu(client, owner_headers, slug=ALFA):
    base = f"/admin/{slug}"
    cats = {}
    for name in ("Cafés", "Doces"):
        cats[name] = (
            await client.post(f"{base}/categories", json={"name": name}, headers=owner_headers)
        ).json()["id"]
    latte = (
        await client.post(
            f"{base}/items",
            json={
                "category_id": cats["Cafés"],
                "name": "Latte",
                "description": "Com leite",
                "price_cents": 1000,
            },
            headers=owner_headers,
        )
    ).json()["id"]
    await client.post(
        f"{base}/items/{latte}/options",
        json={"kind": "size", "name": "Grande", "price_cents": 400},
        headers=owner_headers,
    )
    await client.post(
        f"{base}/items",
        json={"category_id": cats["Doces"], "name": "Brigadeiro", "price_cents": 600},
        headers=owner_headers,
    )
    return cats, latte


async def test_menu_is_public_and_has_categories_items_options(client, team):
    await build_menu(client, team["owner"])

    r = await client.get(f"/t/{ALFA}/menu")

    assert r.status_code == 200
    body = r.json()
    assert body["cafe"] == "Cat Test Alfa"
    assert body["slug"] == ALFA
    assert [c["name"] for c in body["categories"]] == ["Cafés", "Doces"]
    latte = body["categories"][0]["items"][0]
    assert latte["name"] == "Latte"
    assert latte["description"] == "Com leite"
    assert latte["price_cents"] == 1000
    assert latte["options"][0]["name"] == "Grande"
    assert latte["options"][0]["price_cents"] == 400
    assert latte["image_url"] is None


async def test_menu_has_no_admin_fields(client, team):
    await build_menu(client, team["owner"])
    body = (await client.get(f"/t/{ALFA}/menu")).json()
    item = body["categories"][0]["items"][0]
    assert "image_key" not in item and "tenant_id" not in item and "category_id" not in item
    assert "tenant_id" not in body


async def test_menu_shows_image_url_when_there_is_one(client, team, monkeypatch):
    from app.main import app
    from app.storage import get_storage

    class Fake:
        def presign_put(self, key, content_type, size):
            return "http://x"

        async def inspect(self, key):
            from app.storage import StoredObject

            return StoredObject(10, "image/png", b"\x89PNG\r\n\x1a\n" + b"x" * 4)

        async def delete(self, key):
            pass

    app.dependency_overrides[get_storage] = lambda: Fake()
    try:
        _, latte = await build_menu(client, team["owner"])
        ticket = (
            await client.post(
                f"/admin/{ALFA}/items/{latte}/image/upload-url",
                json={"content_type": "image/png", "size": 10},
                headers=team["owner"],
            )
        ).json()
        await client.put(
            f"/admin/{ALFA}/items/{latte}/image", json={"key": ticket["key"]}, headers=team["owner"]
        )
    finally:
        app.dependency_overrides.pop(get_storage, None)

    item = (await client.get(f"/t/{ALFA}/menu")).json()["categories"][0]["items"][0]
    assert item["image_url"] == f"{settings.s3_public_url}/{ticket['key']}"


async def test_menu_of_one_cafe_never_contains_another(client, team):
    await build_menu(client, team["owner"])
    beta_cat = (
        await client.post(
            f"/admin/{BETA}/categories", json={"name": "Segredo"}, headers=team["beta_owner"]
        )
    ).json()
    await client.post(
        f"/admin/{BETA}/items",
        json={"category_id": beta_cat["id"], "name": "Item secreto da Beta", "price_cents": 1},
        headers=team["beta_owner"],
    )

    text = (await client.get(f"/t/{ALFA}/menu")).text

    assert "Item secreto da Beta" not in text
    assert "Segredo" not in text
    assert "Cat Test Beta" not in text


async def test_unknown_slug_is_404(client):
    r = await client.get("/t/cat-test-nao-existe/menu")
    assert r.status_code == 404


async def test_empty_cafe_has_empty_menu(client, team):
    body = (await client.get(f"/t/{BETA}/menu")).json()
    assert body["categories"] == []
    assert body["cafe"] == "Cat Test Beta"


async def test_slug_in_any_case(client, team):
    assert (await client.get(f"/t/{ALFA.upper()}/menu")).json()["slug"] == ALFA
