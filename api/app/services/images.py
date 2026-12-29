"""Regras das imagens de itens: chave por tenant e conferência do que foi enviado."""

import logging
import re
import uuid

from app.config import settings
from app.errors import AppError
from app.storage import Storage, StorageError

log = logging.getLogger("app")

EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def item_prefix(tenant_id: uuid.UUID, item_id: uuid.UUID) -> str:
    return f"tenants/{tenant_id}/items/{item_id}"


def branding_prefix(tenant_id: uuid.UUID, kind: str) -> str:
    return f"tenants/{tenant_id}/branding/{kind}"


def new_key(prefix: str, content_type: str) -> str:
    """Chave nova dentro do prefixo (sempre de um tenant): nunca reaproveita nome de arquivo."""
    return f"{prefix}/{uuid.uuid4().hex}.{EXTENSIONS[content_type]}"


def _looks_like(content_type: str, head: bytes) -> bool:
    if content_type == "image/jpeg":
        return head.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    return head[:4] == b"RIFF" and head[8:12] == b"WEBP"


def unavailable() -> AppError:
    return AppError(503, "storage_unavailable", "O armazenamento de imagens está indisponível")


async def check_upload(storage: Storage, prefix: str, key: str) -> None:
    """Só aceita uma chave dentro do prefixo informado (do tenant e do alvo), com um arquivo que é mesmo
    a imagem declarada."""
    pattern = re.escape(prefix) + r"/[0-9a-f]{32}\.(jpg|png|webp)"
    match = re.fullmatch(pattern, key)
    if not match:  # inclui chave de outro tenant ou de outro alvo: nem consultamos o armazenamento
        raise AppError(422, "invalid_image", "Imagem inválida")
    try:
        stored = await storage.inspect(key)
    except StorageError:
        log.exception("falha ao conferir a imagem %s", key)
        raise unavailable() from None
    if stored is None:
        raise AppError(
            422, "image_not_uploaded", "A imagem não chegou ao armazenamento; envie de novo"
        )

    content_type = next(t for t, ext in EXTENSIONS.items() if ext == match[1])
    if (
        stored.size > settings.max_image_bytes
        or stored.content_type != content_type
        or not _looks_like(content_type, stored.head)
    ):
        await discard(storage, key)
        raise AppError(422, "invalid_image", "O arquivo não é uma imagem JPEG, PNG ou WebP válida")


async def discard(storage: Storage, key: str | None) -> None:
    """Apaga sem derrubar a requisição: um arquivo órfão é melhor que um erro depois de salvar."""
    if not key:
        return
    try:
        await storage.delete(key)
    except StorageError:
        log.exception("não foi possível apagar %s", key)
