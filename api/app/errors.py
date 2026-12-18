"""Formato único de erro da API e identificador de requisição.

Todo erro sai neste formato, com `code` estável para o frontend decidir o que mostrar:

    {"error": {"code": "slug_taken", "message": "Esse endereço já está em uso",
               "request_id": "3f2a..."}}

Erros de validação (422) trazem também `fields`, sem repetir o valor enviado (poderia ser uma senha).
Erros inesperados viram 500 genérico: o detalhe vai para o log, nunca para a resposta.
"""

import logging
import re
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("app")

REQUEST_ID_HEADER = "X-Request-ID"
_VALID_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")

# Código padrão quando o erro não define um próprio (ex.: 404 de rota inexistente, 405)
STATUS_CODES = {
    400: "bad_request",
    401: "unauthenticated",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    422: "validation_error",
    429: "too_many_requests",
}


# Mensagens em português para os erros gerados pelo próprio framework (rota ou método inexistente)
FRAMEWORK_MESSAGES = {404: "Recurso não encontrado", 405: "Método não permitido"}


class AppError(HTTPException):
    """Erro esperado da aplicação: status HTTP, código estável e mensagem para o usuário."""

    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(status_code=status_code, detail=message)
        self.code = code


def request_id_of(request: Request) -> str:
    return getattr(request.state, "request_id", "-")


def _error_response(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    *,
    fields: list[dict] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body: dict = {"code": code, "message": message, "request_id": request_id_of(request)}
    if fields is not None:
        body["fields"] = fields
    response_headers = {REQUEST_ID_HEADER: request_id_of(request), **(headers or {})}
    return JSONResponse({"error": body}, status_code=status_code, headers=response_headers)


async def request_id_middleware(request: Request, call_next):
    incoming = request.headers.get(REQUEST_ID_HEADER, "")
    request.state.request_id = incoming if _VALID_REQUEST_ID.match(incoming) else uuid.uuid4().hex
    response = await call_next(request)
    response.headers[REQUEST_ID_HEADER] = request.state.request_id
    return response


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        code = getattr(exc, "code", None) or STATUS_CODES.get(exc.status_code, "http_error")
        if isinstance(exc, AppError):
            message = exc.detail
        else:
            message = FRAMEWORK_MESSAGES.get(exc.status_code, "Erro na requisição")
        return _error_response(request, exc.status_code, code, message, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        fields = [
            {
                "field": ".".join(str(part) for part in err["loc"]),
                "code": err["type"],
                "message": err["msg"],
            }
            for err in exc.errors()  # não inclui err["input"]: pode conter senhas
        ]
        return _error_response(request, 422, "validation_error", "Dados inválidos", fields=fields)

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception):
        log.exception("erro inesperado [request_id=%s]", request_id_of(request), exc_info=exc)
        return _error_response(request, 500, "internal_error", "Erro interno do servidor")
