"""Senhas (argon2id) e tokens de acesso (JWT HS256)."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.config import settings

ALGORITHM = "HS256"

_hasher = PasswordHasher()  # argon2id com os parâmetros padrão recomendados
# Hash descartável: quando o e-mail não existe, o login verifica contra ele para gastar o mesmo
# tempo de um login real e não revelar (pelo tempo de resposta) quais e-mails têm conta.
DUMMY_HASH = _hasher.hash("senha-descartavel-so-para-igualar-o-tempo")


# argon2 é CPU-bound e bloqueante: roda em thread para não travar o event loop.
async def hash_password(password: str) -> str:
    return await asyncio.to_thread(_hasher.hash, password)


async def verify_password(password_hash: str, password: str) -> bool:
    def _verify() -> bool:
        try:
            return _hasher.verify(password_hash, password)
        except (VerificationError, InvalidHashError):  # inclui VerifyMismatchError
            return False

    return await asyncio.to_thread(_verify)


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def create_access_token(user_id: uuid.UUID, now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "typ": "access",
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGORITHM)


def decode_access_token(token: str) -> uuid.UUID | None:
    """Id do usuário se o token for válido; None em qualquer outro caso."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[ALGORITHM],  # lista fixa: recusa "none" e troca de algoritmo
            options={"require": ["exp", "iat", "sub"]},
        )
        if payload.get("typ") != "access":
            return None
        return uuid.UUID(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        return None
