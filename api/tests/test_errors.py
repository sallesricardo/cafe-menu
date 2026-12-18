"""Formato único de erro, identificador de requisição e erros inesperados."""

import logging
import re
import uuid
from pathlib import Path

import pytest
from fastapi import FastAPI, HTTPException
from helpers import cookie, error_of, login_token, register
from httpx import ASGITransport, AsyncClient

from app.errors import REQUEST_ID_HEADER, install_error_handlers, request_id_middleware


def new_email() -> str:
    return f"auth-test-err-{uuid.uuid4().hex[:6]}@example.com"


@pytest.fixture(autouse=True)
async def clean_users():
    from helpers import owner_sql

    await owner_sql("DELETE FROM users WHERE email LIKE 'auth-test-err-%'")
    yield
    await owner_sql("DELETE FROM users WHERE email LIKE 'auth-test-err-%'")


# ------------------------------------------------------------------ envelope


async def test_every_error_status_uses_the_same_envelope(client, team):
    email = new_email()
    await register(client, email)
    dup = await register(client, email)
    cases = {
        (401, "unauthenticated"): await client.get("/auth/me"),
        (403, "forbidden"): await client.post(
            "/admin/cat-test-alfa/categories", json={"name": "X"}, headers=team["staff"]
        ),
        (404, "cafe_not_found"): await client.get(
            "/admin/cat-test-alfa/categories", headers=team["outsider"]
        ),
        (404, "not_found"): await client.get("/rota/que/nao/existe"),
        (405, "method_not_allowed"): await client.post("/health"),
        (409, "email_taken"): dup,
        (422, "validation_error"): await client.post("/auth/register", json={}),
    }
    for (status, code), response in cases.items():
        assert response.status_code == status, code
        err = error_of(response)
        assert err["code"] == code
        assert isinstance(err["message"], str) and err["message"]
        assert re.fullmatch(r"[A-Za-z0-9._-]{8,64}", err["request_id"])


async def test_validation_errors_list_fields_without_echoing_the_input(client):
    secret = "senha-secreta-curta"
    r = await client.post("/auth/register", json={"email": "nao-e-email", "password": secret[:5]})

    err = error_of(r)
    assert err["code"] == "validation_error"
    fields = {f["field"]: f for f in err["fields"]}
    assert set(fields) == {"body.email", "body.password"}
    assert all(set(f) == {"field", "code", "message"} for f in fields.values())
    assert "nao-e-email" not in r.text and secret[:5] not in r.text  # o valor enviado não volta


async def test_validation_errors_point_to_query_and_path_params(client, team):
    r = await client.get("/admin/cat-test-alfa/items?limit=0", headers=team["owner"])
    assert r.status_code == 422
    assert [f["field"] for f in error_of(r)["fields"]] == ["query.limit"]

    r = await client.get("/admin/cat-test-alfa/items/nao-e-uuid", headers=team["owner"])
    assert [f["field"] for f in error_of(r)["fields"]] == ["path.item_id"]


async def test_http_exception_headers_are_preserved():
    app = FastAPI()
    install_error_handlers(app)

    @app.get("/x")
    async def x():
        raise HTTPException(401, "precisa de cookie", headers={"WWW-Authenticate": "Cookie"})

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        r = await c.get("/x")
    assert r.headers["www-authenticate"] == "Cookie"
    assert error_of(r)["code"] == "unauthenticated"


# ------------------------------------------------------------------ request id


async def test_every_response_has_a_request_id_and_errors_repeat_it(client):
    ok = await client.get("/health")
    bad = await client.get("/auth/me")

    assert re.fullmatch(r"[0-9a-f]{32}", ok.headers[REQUEST_ID_HEADER])
    assert error_of(bad)["request_id"] == bad.headers[REQUEST_ID_HEADER]
    assert ok.headers[REQUEST_ID_HEADER] != bad.headers[REQUEST_ID_HEADER]


async def test_a_valid_incoming_request_id_is_kept_and_an_invalid_one_is_replaced(client):
    kept = await client.get("/auth/me", headers={REQUEST_ID_HEADER: "meu-id-123456"})
    assert kept.headers[REQUEST_ID_HEADER] == "meu-id-123456"
    assert error_of(kept)["request_id"] == "meu-id-123456"

    for bad in ("curto", "tem espaco e simbolos!", "x" * 65, "<script>alert(1)</script>"):
        r = await client.get("/health", headers={REQUEST_ID_HEADER: bad})
        assert r.headers[REQUEST_ID_HEADER] != bad
        assert re.fullmatch(r"[0-9a-f]{32}", r.headers[REQUEST_ID_HEADER])


# ------------------------------------------------------------------ erros inesperados


async def test_unexpected_errors_become_a_generic_500_and_are_logged(caplog):
    app = FastAPI()
    install_error_handlers(app)
    app.middleware("http")(request_id_middleware)

    @app.get("/boom")
    async def boom():
        raise RuntimeError("detalhe-interno-que-nao-pode-vazar")

    transport = ASGITransport(app=app, raise_app_exceptions=False)
    with caplog.at_level(logging.ERROR, logger="app"):
        async with AsyncClient(transport=transport, base_url="http://t") as c:
            r = await c.get("/boom", headers={REQUEST_ID_HEADER: "id-do-teste-500"})

    err = error_of(r)
    assert (r.status_code, err["code"]) == (500, "internal_error")
    assert err["request_id"] == "id-do-teste-500" == r.headers[REQUEST_ID_HEADER]
    assert "detalhe-interno" not in r.text and "RuntimeError" not in r.text  # nada vaza
    assert "detalhe-interno-que-nao-pode-vazar" in caplog.text  # mas fica no log
    assert "id-do-teste-500" in caplog.text  # com o id para achar a ocorrência


# ------------------------------------------------------------------ códigos


def test_error_codes_in_the_source_are_snake_case_and_consistent():
    """Guarda estática: o frontend depende destes códigos, então não podem ter formato livre."""
    source = "\n".join(p.read_text() for p in Path("app").rglob("*.py"))
    codes = re.findall(r"AppError\(\s*\d+,\s*\"([^\"]+)\"", source)
    codes += re.findall(r"_flush_or_409\([^,]+,\s*\"([^\"]+)\"", source)
    assert len(codes) >= 15
    assert all(re.fullmatch(r"[a-z]+(_[a-z]+)*", c) for c in codes), codes


async def test_logged_in_requests_still_work_end_to_end(client):
    """Sanidade: o novo tratamento de erros não atrapalha o caminho feliz."""
    email = new_email()
    await register(client, email)
    r = await client.get("/auth/me", headers=cookie(await login_token(client, email)))
    assert r.status_code == 200 and "error" not in r.json()


async def test_framework_errors_have_portuguese_messages(client):
    missing = error_of(await client.get("/rota/que/nao/existe"))
    wrong_method = error_of(await client.post("/health"))
    assert (missing["code"], missing["message"]) == ("not_found", "Recurso não encontrado")
    assert (wrong_method["code"], wrong_method["message"]) == (
        "method_not_allowed",
        "Método não permitido",
    )


def test_every_error_code_is_documented_in_the_readme():
    """Os códigos são contrato com o frontend: código novo sem documentação faz este teste falhar."""
    source = "\n".join(p.read_text() for p in Path("app").rglob("*.py"))
    codes = set(re.findall(r"AppError\(\s*\d+,\s*\"([^\"]+)\"", source))
    codes |= set(re.findall(r"_flush_or_409\([^,]+,\s*\"([^\"]+)\"", source))
    codes |= {
        "not_found",
        "method_not_allowed",
        "validation_error",
        "internal_error",
        "forbidden",
        "unauthenticated",
    }
    readme = (Path(__file__).resolve().parents[2] / "README.md").read_text()
    missing = sorted(c for c in codes if f"`{c}`" not in readme)
    assert missing == [], f"códigos sem documentação no README: {missing}"
