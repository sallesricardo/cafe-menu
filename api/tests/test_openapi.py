"""O OpenAPI é o contrato com o frontend: descreve os erros reais e o arquivo exportado não pode
ficar desatualizado em relação ao código."""

from pathlib import Path

import pytest

from app.export_openapi import render
from app.main import app

WEB_SNAPSHOT = Path(__file__).resolve().parents[2] / "web" / "openapi.json"
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def operations():
    for path, ops in app.openapi()["paths"].items():
        for method, op in ops.items():
            if method in HTTP_METHODS:
                yield method.upper(), path, op


def schema_ref(response: dict) -> str | None:
    return response.get("content", {}).get("application/json", {}).get("schema", {}).get("$ref")


def test_the_old_fastapi_validation_schema_is_gone():
    schemas = app.openapi()["components"]["schemas"]
    assert "HTTPValidationError" not in schemas and "ValidationError" not in schemas
    assert {"ErrorResponse", "ErrorBody", "ErrorFieldOut"} <= set(schemas)


@pytest.mark.parametrize(
    ("method", "path", "op"), list(operations()), ids=lambda v: v if isinstance(v, str) else ""
)
def test_every_operation_documents_the_real_error_envelope(method, path, op):
    responses = op["responses"]
    assert schema_ref(responses["422"]) == "#/components/schemas/ErrorResponse", (method, path)
    assert schema_ref(responses["default"]) == "#/components/schemas/ErrorResponse", (method, path)


def test_error_body_contract():
    body = app.openapi()["components"]["schemas"]["ErrorBody"]
    assert set(body["required"]) == {
        "code",
        "message",
        "request_id",
    }  # `fields` é opcional (só no 422)
    assert set(body["properties"]) == {"code", "message", "request_id", "fields"}


@pytest.mark.skipif(not WEB_SNAPSHOT.parent.exists(), reason="checkout só da API, sem web/")
def test_exported_openapi_in_web_is_up_to_date():
    """Falha quando a API muda e o `web/openapi.json` não foi regenerado.
    Corrija com: cd web && npm run api:generate"""
    assert WEB_SNAPSHOT.exists(), "web/openapi.json não existe: rode `npm run api:generate` em web/"
    assert WEB_SNAPSHOT.read_text(encoding="utf-8") == render(), (
        "web/openapi.json está desatualizado: rode `npm run api:generate` em web/"
    )
