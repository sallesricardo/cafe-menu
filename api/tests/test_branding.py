"""Aparência da cafeteria: cor, logo e capa. O cardápio público devolve o tema; o painel altera."""

import asyncio

import pytest
from helpers import ALFA, BETA, owner_sql

from app.config import settings
from app.main import app
from app.services import revalidate
from app.storage import StoredObject, get_storage

PNG = b"\x89PNG\r\n\x1a\n" + b"x" * 40


class FakeStorage:
    def __init__(self):
        self.objects: dict[str, tuple[str, bytes]] = {}
        self.deleted: list[str] = []

    def presign_put(self, key, content_type, size):
        return f"http://storage.test/{key}"

    async def inspect(self, key):
        if key not in self.objects:
            return None
        content_type, data = self.objects[key]
        return StoredObject(len(data), content_type, data[:12])

    async def delete(self, key):
        self.deleted.append(key)
        self.objects.pop(key, None)


@pytest.fixture
def storage(client):
    fake = FakeStorage()
    app.dependency_overrides[get_storage] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_storage, None)


@pytest.fixture
def sent(monkeypatch):
    calls = []

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, **kwargs):
            calls.append(kwargs["json"]["slug"])

            class R:
                status_code = 200

            return R()

    monkeypatch.setattr(revalidate, "make_client", lambda: FakeClient())
    monkeypatch.setattr(settings, "revalidate_secret", "x" * 40)
    return calls


async def _drain():
    from app.main import background_tasks

    while background_tasks:
        await asyncio.gather(*list(background_tasks), return_exceptions=True)


def base(slug=ALFA):
    return f"/admin/{slug}/branding"


def code(response):
    return response.json()["error"]["code"]


async def menu_theme(client, slug=ALFA):
    return (await client.get(f"/t/{slug}/menu")).json()["theme"]


# ------------------------------------------------------------------ cor


async def test_default_theme_is_empty(client, team):
    assert await menu_theme(client, ALFA) == {
        "primary_color": None,
        "logo_url": None,
        "cover_url": None,
    }


async def test_owner_sets_color_and_menu_shows_it_in_lowercase(client, team, sent):
    r = await client.put(base(), json={"primary_color": "#8B5E3C"}, headers=team["owner"])

    assert r.status_code == 200
    assert r.json()["primary_color"] == "#8b5e3c"
    assert (await menu_theme(client))["primary_color"] == "#8b5e3c"


async def test_admin_can_set_color(client, team):
    r = await client.put(base(), json={"primary_color": "#123456"}, headers=team["admin"])
    assert r.status_code == 200


async def test_null_resets_to_default(client, team):
    await client.put(base(), json={"primary_color": "#123456"}, headers=team["owner"])
    r = await client.put(base(), json={"primary_color": None}, headers=team["owner"])
    assert r.json()["primary_color"] is None


@pytest.mark.parametrize(
    "value", ["#abc", "8b5e3c", "#8b5e3", "#8b5e3cc", "vermelho", "#gggggg", " #8b5e3c", "#8b5e3c;"]
)
async def test_invalid_color_is_422_and_nothing_changes(client, team, value):
    r = await client.put(base(), json={"primary_color": value}, headers=team["owner"])
    assert r.status_code == 422
    assert (await menu_theme(client))["primary_color"] is None


async def test_color_format_is_also_enforced_by_the_database(client, team):
    with pytest.raises(Exception, match="theme_color_format"):
        await owner_sql("UPDATE tenants SET theme_color = 'vermelho' WHERE slug = :s", s=ALFA)


async def test_staff_reads_but_cannot_change(client, team):
    assert (await client.get(base(), headers=team["staff"])).status_code == 200
    assert (
        await client.put(base(), json={"primary_color": "#123456"}, headers=team["staff"])
    ).status_code == 403


async def test_outsiders_and_other_cafes_get_404(client, team):
    assert (await client.get(base(), headers=team["outsider"])).status_code == 404
    assert (
        await client.put(base(), json={"primary_color": "#123456"}, headers=team["beta_owner"])
    ).status_code == 404
    assert (await menu_theme(client))["primary_color"] is None


async def test_color_change_revalidates_the_menu(client, team, sent):
    await client.put(base(), json={"primary_color": "#123456"}, headers=team["owner"])
    await _drain()
    assert sent == [ALFA]


async def test_staff_color_attempt_does_not_revalidate(client, team, sent):
    await client.put(base(), json={"primary_color": "#123456"}, headers=team["staff"])
    await _drain()
    assert sent == []


# ------------------------------------------------------------------ logo e capa


async def upload(client, headers, kind, data=PNG, storage=None):
    ticket = (
        await client.post(
            f"{base()}/{kind}/upload-url",
            json={"content_type": "image/png", "size": len(data)},
            headers=headers,
        )
    ).json()
    storage.objects[ticket["key"]] = ("image/png", data)
    return ticket["key"]


async def test_logo_and_cover_upload_show_in_the_menu(client, team, storage):
    logo = await upload(client, team["owner"], "logo", storage=storage)
    cover = await upload(client, team["owner"], "cover", storage=storage)

    assert (
        await client.put(f"{base()}/logo", json={"key": logo}, headers=team["owner"])
    ).status_code == 200
    assert (
        await client.put(f"{base()}/cover", json={"key": cover}, headers=team["owner"])
    ).status_code == 200

    theme = await menu_theme(client)
    assert theme["logo_url"] == f"{settings.s3_public_url}/{logo}"
    assert theme["cover_url"] == f"{settings.s3_public_url}/{cover}"
    assert "/branding/logo/" in logo and "/branding/cover/" in cover


async def test_upload_keys_live_under_the_tenant(client, team, storage):
    ticket = (
        await client.post(
            f"{base()}/logo/upload-url",
            json={"content_type": "image/png", "size": 50},
            headers=team["owner"],
        )
    ).json()
    assert ticket["key"].startswith(f"tenants/{team['alfa_id']}/branding/logo/")


async def test_replacing_the_logo_deletes_the_previous_file(client, team, storage):
    first = await upload(client, team["owner"], "logo", storage=storage)
    await client.put(f"{base()}/logo", json={"key": first}, headers=team["owner"])
    second = await upload(client, team["owner"], "logo", storage=storage)
    await client.put(f"{base()}/logo", json={"key": second}, headers=team["owner"])

    assert storage.deleted == [first]


async def test_deleting_the_cover_removes_it_from_menu_and_storage(client, team, storage):
    cover = await upload(client, team["owner"], "cover", storage=storage)
    await client.put(f"{base()}/cover", json={"key": cover}, headers=team["owner"])

    r = await client.delete(f"{base()}/cover", headers=team["owner"])

    assert r.status_code == 204
    assert (await menu_theme(client))["cover_url"] is None
    assert storage.deleted == [cover]


async def test_a_logo_key_cannot_be_used_as_cover(client, team, storage):
    logo = await upload(client, team["owner"], "logo", storage=storage)
    r = await client.put(f"{base()}/cover", json={"key": logo}, headers=team["owner"])
    assert (r.status_code, code(r)) == (422, "invalid_image")


async def test_a_file_of_another_cafe_cannot_be_attached(client, team, storage):
    beta_ticket = (
        await client.post(
            f"/admin/{BETA}/branding/logo/upload-url",
            json={"content_type": "image/png", "size": 50},
            headers=team["beta_owner"],
        )
    ).json()
    r = await client.put(f"{base()}/logo", json={"key": beta_ticket["key"]}, headers=team["owner"])
    assert (r.status_code, code(r)) == (422, "invalid_image")


async def test_fake_image_is_rejected(client, team, storage):
    key = await upload(
        client, team["owner"], "logo", data=b"<html>nao sou imagem</html>", storage=storage
    )
    storage.objects[key] = ("image/png", b"<html>nao sou imagem</html>")
    r = await client.put(f"{base()}/logo", json={"key": key}, headers=team["owner"])
    assert (r.status_code, code(r)) == (422, "invalid_image")
    assert (await menu_theme(client))["logo_url"] is None


async def test_staff_cannot_upload_or_delete_images(client, team, storage):
    assert (
        await client.post(
            f"{base()}/logo/upload-url",
            json={"content_type": "image/png", "size": 5},
            headers=team["staff"],
        )
    ).status_code == 403
    assert (await client.delete(f"{base()}/logo", headers=team["staff"])).status_code == 403


async def test_unknown_kind_is_422(client, team, storage):
    r = await client.post(
        f"{base()}/banner/upload-url",
        json={"content_type": "image/png", "size": 5},
        headers=team["owner"],
    )
    assert r.status_code == 422


async def test_image_change_revalidates_the_menu(client, team, storage, sent):
    logo = await upload(client, team["owner"], "logo", storage=storage)
    await client.put(f"{base()}/logo", json={"key": logo}, headers=team["owner"])
    await _drain()
    assert sent == [ALFA]
