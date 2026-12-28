"""Guarda automática: toda rota nova nasce protegida.

Percorre o OpenAPI da aplicação e exige 401 sem login em tudo que não esteja na lista de rotas
públicas abaixo. Esquecer a dependência de autenticação em uma rota nova faz este teste falhar.
"""

import re

import pytest
from helpers import error_of

from app.main import app

# (método, caminho) realmente públicos. Qualquer entrada nova aqui deve ser uma decisão consciente.
PUBLIC = {
    ("GET", "/health"),
    ("GET", "/health/db"),
    ("POST", "/auth/register"),
    ("POST", "/auth/login"),
    ("POST", "/auth/logout"),
    ("GET", "/t/{slug}/categories"),
    ("GET", "/t/{slug}/menu"),
}
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}
UUID = "00000000-0000-4000-8000-000000000000"


def all_routes() -> list[tuple[str, str]]:
    schema = app.openapi()
    return [
        (method.upper(), path)
        for path, operations in schema["paths"].items()
        for method in operations
        if method in HTTP_METHODS
    ]


def concrete(path: str) -> str:
    return re.sub(r"\{slug\}", "qualquer-slug", re.sub(r"\{(?!slug)[^}]+\}", UUID, path))


def test_the_public_list_matches_real_routes():
    existing = set(all_routes())
    assert PUBLIC <= existing, (
        f"rota pública inexistente (lista desatualizada): {PUBLIC - existing}"
    )


def test_the_guard_actually_covers_the_protected_surface():
    protected = [r for r in all_routes() if r not in PUBLIC]
    # categorias (5) + itens (6) + opções (3) + POST /tenants + GET /auth/me = 16 hoje; só cresce
    assert len(protected) >= 16
    assert all(path.startswith("/admin/") for _, path in protected if path.count("/") > 2)


@pytest.mark.parametrize(
    ("method", "path"),
    sorted(r for r in all_routes() if r not in PUBLIC),
    ids=lambda v: v,
)
async def test_protected_route_requires_login(client, method, path):
    r = await client.request(method, concrete(path), json={} if method != "GET" else None)
    assert r.status_code == 401, f"{method} {path} respondeu {r.status_code} sem login"
    assert error_of(r)["code"] == "unauthenticated"
