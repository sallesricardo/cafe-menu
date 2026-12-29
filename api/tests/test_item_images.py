"""Imagens de itens. A lógica usa um armazenamento falso; a assinatura é testada contra um S3 de verdade
(SeaweedFS), e esses testes são pulados quando ele não está no ar."""

import urllib.error
import urllib.request
import uuid

import pytest
from helpers import ALFA, BETA, owner_sql

from app.config import settings
from app.main import app
from app.storage import Storage, StorageError, StoredObject, get_storage

PNG = b"\x89PNG\r\n\x1a\n" + b"x" * 40
JPEG = b"\xff\xd8\xff\xe0" + b"x" * 40
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"x" * 40


class FakeStorage:
    def __init__(self):
        self.objects: dict[str, tuple[str, bytes]] = {}
        self.deleted: list[str] = []
        self.down = False

    def presign_put(self, key, content_type, size):
        return f"http://storage.test/{key}?type={content_type}&size={size}"

    def put(self, key, content_type, data):
        self.objects[key] = (content_type, data)

    async def inspect(self, key):
        if self.down:
            raise StorageError("fora do ar")
        if key not in self.objects:
            return None
        content_type, data = self.objects[key]
        return StoredObject(len(data), content_type, data[:12])

    async def delete(self, key):
        if self.down:
            raise StorageError("fora do ar")
        self.deleted.append(key)
        self.objects.pop(key, None)


@pytest.fixture
def storage(client):
    fake = FakeStorage()
    app.dependency_overrides[get_storage] = lambda: fake
    return fake


async def make_item(client, headers, slug=ALFA, name="Latte") -> str:
    base = f"/admin/{slug}"
    c = await client.post(f"{base}/categories", json={"name": f"Cat {name}"}, headers=headers)
    r = await client.post(
        f"{base}/items",
        json={"category_id": c.json()["id"], "name": name, "price_cents": 100},
        headers=headers,
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def url(item_id, suffix="", slug=ALFA):
    return f"/admin/{slug}/items/{item_id}/image{suffix}"


async def request_upload(client, headers, item_id, content_type="image/png", size=None):
    size = len(PNG) if size is None else size
    return await client.post(
        url(item_id, "/upload-url"),
        json={"content_type": content_type, "size": size},
        headers=headers,
    )


async def upload(client, storage, headers, item_id, data=PNG, content_type="image/png"):
    ticket = (await request_upload(client, headers, item_id, content_type, len(data))).json()
    storage.put(ticket["key"], content_type, data)
    return ticket["key"]


async def confirm(client, headers, item_id, key):
    return await client.put(url(item_id), json={"key": key}, headers=headers)


def code(response):
    return response.json()["error"]["code"]


@pytest.mark.parametrize(
    ("content_type", "data", "ext"),
    [("image/png", PNG, "png"), ("image/jpeg", JPEG, "jpg"), ("image/webp", WEBP, "webp")],
)
async def test_upload_and_confirm(client, team, storage, content_type, data, ext):
    item = await make_item(client, team["owner"])

    ticket = (await request_upload(client, team["admin"], item, content_type, len(data))).json()
    assert ticket["key"].startswith(f"tenants/{team['alfa_id']}/items/{item}/")
    assert ticket["key"].endswith(f".{ext}")
    assert ticket["headers"] == {"Content-Type": content_type}
    storage.put(ticket["key"], content_type, data)

    r = await confirm(client, team["owner"], item, ticket["key"])

    assert r.status_code == 200
    assert r.json()["image_url"] == f"{settings.s3_public_url}/{ticket['key']}"
    assert "image_key" not in r.json()
    listed = await client.get(f"/admin/{ALFA}/items", headers=team["staff"])
    assert listed.json()["data"][0]["image_url"] == r.json()["image_url"]


@pytest.mark.parametrize(
    "body",
    [
        {"content_type": "image/gif", "size": 10},
        {"content_type": "text/html", "size": 10},
        {"content_type": "image/svg+xml", "size": 10},
        {"content_type": "image/png", "size": 0},
        {"content_type": "image/png", "size": settings.max_image_bytes + 1},
    ],
)
async def test_upload_url_refuses_bad_type_or_size(client, team, storage, body):
    item = await make_item(client, team["owner"])
    r = await client.post(url(item, "/upload-url"), json=body, headers=team["owner"])
    assert r.status_code == 422


async def test_staff_and_outsiders_cannot_change_images(client, team, storage):
    item = await make_item(client, team["owner"])
    for who, status in (("staff", 403), ("outsider", 404), ("beta_owner", 404)):
        assert (await request_upload(client, team[who], item)).status_code == status
        assert (await confirm(client, team[who], item, "x")).status_code == status
        assert (await client.delete(url(item), headers=team[who])).status_code == status


async def test_cannot_attach_a_file_of_another_cafe_or_item(client, team, storage):
    mine = await make_item(client, team["owner"])
    other = await make_item(client, team["owner"], name="Outro")
    theirs = await make_item(client, team["beta_owner"], BETA)
    beta_ticket = await client.post(
        url(theirs, "/upload-url", BETA),
        json={"content_type": "image/png", "size": len(PNG)},
        headers=team["beta_owner"],
    )
    beta_key = beta_ticket.json()["key"]
    storage.put(beta_key, "image/png", PNG)
    other_key = await upload(client, storage, team["owner"], other)
    traversal = f"tenants/{team['alfa_id']}/items/{mine}/../../../{beta_key}"

    # Duas camadas recusam: a chave com "../" e espaços é barrada pelo schema (validation_error); as
    # chaves bem formadas de outro tenant/item chegam à checagem do serviço (invalid_image).
    for key in (beta_key, other_key, traversal, "qualquer"):
        r = await confirm(client, team["owner"], mine, key)
        assert r.status_code == 422, key
        assert code(r) in ("invalid_image", "validation_error"), key
    assert beta_key in storage.objects  # o arquivo alheio não é apagado


async def test_confirm_without_upload(client, team, storage):
    item = await make_item(client, team["owner"])
    ticket = (await request_upload(client, team["owner"], item)).json()

    r = await confirm(client, team["owner"], item, ticket["key"])

    assert (r.status_code, code(r)) == (422, "image_not_uploaded")


@pytest.mark.parametrize(
    ("stored_type", "data"),
    [
        ("image/png", b"<html><script>alert(1)</script></html>"),
        ("text/html", PNG),
        ("image/png", JPEG),
        ("image/png", PNG + b"x" * settings.max_image_bytes),
    ],
    ids=["html-disfarcado", "tipo-errado", "bytes-de-outro-formato", "grande-demais"],
)
async def test_fake_images_are_rejected_and_removed(client, team, storage, stored_type, data):
    item = await make_item(client, team["owner"])
    ticket = (await request_upload(client, team["owner"], item)).json()
    storage.put(ticket["key"], stored_type, data)

    r = await confirm(client, team["owner"], item, ticket["key"])

    assert (r.status_code, code(r)) == (422, "invalid_image")
    assert ticket["key"] in storage.deleted
    current = await client.get(f"/admin/{ALFA}/items/{item}", headers=team["owner"])
    assert current.json()["image_url"] is None


async def test_replacing_removing_and_deleting_the_item_clean_the_storage(client, team, storage):
    owner = team["owner"]
    item = await make_item(client, owner)
    first = await upload(client, storage, owner, item)
    await confirm(client, owner, item, first)
    assert (await confirm(client, owner, item, first)).status_code == 200  # repetir não apaga
    assert storage.deleted == []

    second = await upload(client, storage, owner, item)
    await confirm(client, owner, item, second)
    assert storage.deleted == [first]

    assert (await client.delete(url(item), headers=owner)).status_code == 204
    assert storage.deleted == [first, second]

    third = await upload(client, storage, owner, item)
    await confirm(client, owner, item, third)
    assert (await client.delete(f"/admin/{ALFA}/items/{item}", headers=owner)).status_code == 204
    assert storage.deleted == [first, second, third]


async def test_storage_down(client, team, storage):
    owner = team["owner"]
    item = await make_item(client, owner)
    key = await upload(client, storage, owner, item)
    await confirm(client, owner, item, key)
    new = await upload(client, storage, owner, item)
    storage.down = True

    r = await confirm(client, owner, item, new)
    assert (r.status_code, code(r)) == (503, "storage_unavailable")
    # excluir o item continua funcionando: o arquivo órfão fica registrado no log
    assert (await client.delete(f"/admin/{ALFA}/items/{item}", headers=owner)).status_code == 204
    (row,) = await owner_sql("SELECT count(*) AS n FROM items WHERE id = :i", i=uuid.UUID(item))
    assert row.n == 0


# ------------------------------------------------------------------ contra o S3 de verdade


def http(method, target, data=None, headers=None):
    request = urllib.request.Request(target, data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=5) as r:
            return r.status, r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.headers


@pytest.fixture(scope="module")
def real_storage():
    try:
        urllib.request.urlopen(settings.s3_endpoint, timeout=1)
    except urllib.error.HTTPError:
        pass  # respondeu (403 sem credencial): está no ar
    except OSError:
        pytest.skip("armazenamento S3 fora do ar (docker compose up -d storage)")
    storage = Storage()
    storage.prepare_bucket()
    return storage


async def test_real_signature_locks_type_and_size(real_storage):
    key = f"tests/{uuid.uuid4().hex}.png"
    target = real_storage.presign_put(key, "image/png", len(PNG))
    headers = {"Content-Type": "image/png"}

    assert http("PUT", target, PNG + b"mais", headers)[0] == 403
    assert http("PUT", target, PNG, {"Content-Type": "text/html"})[0] == 403
    assert http("PUT", target, PNG, headers)[0] == 200

    stored = await real_storage.inspect(key)
    assert (stored.size, stored.content_type, stored.head) == (len(PNG), "image/png", PNG[:12])
    public = f"{settings.s3_public_url}/{key}"
    assert http("GET", public)[0] == 200
    assert http("PUT", public, b"x")[0] == 403
    assert http("DELETE", public)[0] == 403
    await real_storage.delete(key)
    assert await real_storage.inspect(key) is None


def test_real_cors_allows_only_the_frontend(real_storage):
    target = real_storage.presign_put("tests/cors.png", "image/png", 1)

    def preflight(origin):
        return http(
            "OPTIONS",
            target,
            headers={"Origin": origin, "Access-Control-Request-Method": "PUT"},
        )

    assert preflight(settings.web_origin)[1]["Access-Control-Allow-Origin"] == settings.web_origin
    assert preflight("http://site-estranho.example")[1].get("Access-Control-Allow-Origin") is None
