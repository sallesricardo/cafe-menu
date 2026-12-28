"""Mudança no cardápio avisa o frontend para descartar o cache. A escrita nunca depende disso."""

import asyncio

import pytest
from helpers import ALFA

from app import main as app_main
from app.config import settings
from app.services import revalidate


class FakeClient:
    """Cliente falso só para o envio ao frontend (o cliente HTTP dos testes continua real)."""

    def __init__(self, post):
        self._post = post

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, **kwargs):
        return await self._post(self, url, **kwargs)


@pytest.fixture
def sent(monkeypatch):
    """Substitui o envio real ao frontend por um registro de chamadas."""
    calls = []

    async def fake_post(self, url, **kwargs):
        calls.append((url, kwargs))

        class R:
            status_code = 200

        return R()

    monkeypatch.setattr(revalidate, "make_client", lambda: FakeClient(fake_post))
    monkeypatch.setattr(settings, "revalidate_secret", "x" * 40)
    return calls


async def drain():
    """Espera as revalidações em segundo plano terminarem."""
    while app_main.background_tasks:
        await asyncio.gather(*list(app_main.background_tasks), return_exceptions=True)
    await asyncio.sleep(0)


async def test_creating_a_category_revalidates_the_menu(client, team, sent):
    r = await client.post(
        f"/admin/{ALFA}/categories", json={"name": "Bebidas"}, headers=team["owner"]
    )
    assert r.status_code == 201
    await drain()

    assert len(sent) == 1
    url, kwargs = sent[0]
    assert url.endswith("/api/revalidate")
    assert kwargs["json"] == {"slug": ALFA}
    assert kwargs["headers"]["x-revalidate-secret"] == "x" * 40


async def test_staff_writes_are_refused_and_do_not_revalidate(client, team, sent):
    r = await client.post(f"/admin/{ALFA}/categories", json={"name": "X"}, headers=team["staff"])
    assert r.status_code == 403
    await drain()
    assert sent == []


async def test_reads_do_not_revalidate(client, team, sent):
    await client.get(f"/admin/{ALFA}/categories", headers=team["owner"])
    await client.get(f"/t/{ALFA}/menu")
    await drain()
    assert sent == []


async def test_no_secret_means_no_call(client, team, sent, monkeypatch):
    monkeypatch.setattr(settings, "revalidate_secret", "")
    await client.post(f"/admin/{ALFA}/categories", json={"name": "Bebidas"}, headers=team["owner"])
    await drain()
    assert sent == []


async def test_frontend_down_does_not_fail_the_write(client, team, monkeypatch):
    """O frontend fora do ar não pode fazer o painel errar: a escrita já está salva."""
    import httpx

    async def down(self, url, **kwargs):
        raise httpx.ConnectError("frontend fora do ar")

    monkeypatch.setattr(revalidate, "make_client", lambda: FakeClient(down))
    monkeypatch.setattr(settings, "revalidate_secret", "x" * 40)

    r = await client.post(
        f"/admin/{ALFA}/categories", json={"name": "Sobrevive"}, headers=team["owner"]
    )
    await drain()

    assert r.status_code == 201
    listed = await client.get(f"/t/{ALFA}/menu")
    assert "Sobrevive" in [c["name"] for c in listed.json()["categories"]]


async def test_failed_write_does_not_revalidate(client, team, sent):
    """Erro de validação não muda nada: não deve avisar o frontend."""
    r = await client.post(f"/admin/{ALFA}/categories", json={"name": ""}, headers=team["owner"])
    assert r.status_code == 422
    await drain()
    assert sent == []


async def test_revalidate_helper_logs_non_200_without_raising(monkeypatch, caplog):
    class Bad:
        status_code = 500

    async def bad(self, url, **kwargs):
        return Bad()

    monkeypatch.setattr(revalidate, "make_client", lambda: FakeClient(bad))
    monkeypatch.setattr(settings, "revalidate_secret", "x" * 40)
    await revalidate.revalidate_menu(ALFA)
    assert "respondeu 500" in caplog.text
