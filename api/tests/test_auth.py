import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from argon2 import PasswordHasher
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app import security
from app.config import settings
from app.security import ALGORITHM, create_access_token

PASSWORD = "senha-forte-123"


def new_email(tag: str = "a") -> str:
    return f"auth-test-{tag}-{uuid.uuid4().hex[:6]}@example.com"


async def _delete_test_users() -> None:
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'auth-test-%'"))
    await engine.dispose()


@pytest.fixture(autouse=True)
async def clean_users():
    await _delete_test_users()
    yield
    await _delete_test_users()


async def owner_sql(sql: str, **params):
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        result = await conn.execute(text(sql), params)
        rows = result.all() if result.returns_rows else None
    await engine.dispose()
    return rows


async def register(client, email: str, password: str = PASSWORD, **extra):
    return await client.post("/auth/register", json={"email": email, "password": password, **extra})


async def login_token(client, email: str, password: str = PASSWORD) -> str:
    r = await client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.cookies["access_token"]


def cookie(token: str) -> dict[str, str]:
    return {"Cookie": f"access_token={token}"}


# ------------------------------------------------------------------ cadastro


async def test_register_creates_user_with_argon2_hash(client):
    email = new_email()
    r = await register(client, email.upper(), full_name="Ana")
    assert r.status_code == 201
    body = r.json()
    assert body["email"] == email  # normalizado para minúsculas
    assert "password" not in body and "password_hash" not in body

    (row,) = await owner_sql("SELECT password_hash FROM users WHERE email = :e", e=email)
    assert row.password_hash.startswith("$argon2id$")
    assert PASSWORD not in row.password_hash


async def test_register_duplicate_email_is_409_ignoring_case(client):
    email = new_email()
    assert (await register(client, email)).status_code == 201
    assert (await register(client, email.upper())).status_code == 409


@pytest.mark.parametrize(
    ("email", "password"),
    [("nao-e-email", PASSWORD), (None, PASSWORD), ("auth-test-x@example.com", "curta")],
    ids=["email-invalido", "sem-email", "senha-curta"],
)
async def test_register_validates_input(client, email, password):
    r = await client.post("/auth/register", json={"email": email, "password": password})
    assert r.status_code == 422


# ------------------------------------------------------------------ login


async def test_login_sets_httponly_cookie_and_me_works(client):
    email = new_email()
    await register(client, email, full_name="Ana")

    r = await client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200
    set_cookie = r.headers["set-cookie"].lower()
    assert "access_token=" in set_cookie
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie
    assert "path=/" in set_cookie
    assert f"max-age={settings.access_token_minutes * 60}" in set_cookie

    me = await client.get("/auth/me", headers=cookie(r.cookies["access_token"]))
    assert me.status_code == 200
    assert me.json() == {
        "id": r.json()["id"],
        "email": email,
        "full_name": "Ana",
        "memberships": [],
    }


async def test_login_is_case_insensitive_on_email(client):
    email = new_email()
    await register(client, email)
    r = await client.post("/auth/login", json={"email": email.upper(), "password": PASSWORD})
    assert r.status_code == 200


async def test_wrong_password_and_unknown_email_are_indistinguishable(client):
    email = new_email()
    await register(client, email)

    wrong = await client.post("/auth/login", json={"email": email, "password": "senha-errada-1"})
    unknown = await client.post(
        "/auth/login", json={"email": new_email("ghost"), "password": "senha-errada-1"}
    )

    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert "set-cookie" not in wrong.headers and "set-cookie" not in unknown.headers


async def test_inactive_user_cannot_login_nor_use_existing_token(client):
    email = new_email()
    await register(client, email)
    token = await login_token(client, email)

    await owner_sql("UPDATE users SET is_active = false WHERE email = :e", e=email)

    r = await client.post("/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 401
    assert (await client.get("/auth/me", headers=cookie(token))).status_code == 401


async def test_login_upgrades_hash_when_argon2_parameters_change(client, monkeypatch):
    email = new_email()
    await register(client, email)
    (before,) = await owner_sql("SELECT password_hash FROM users WHERE email = :e", e=email)

    # a configuração do servidor ficou mais forte depois do cadastro
    monkeypatch.setattr(
        security, "_hasher", PasswordHasher(time_cost=2, memory_cost=8, parallelism=1)
    )
    await login_token(client, email)

    (after,) = await owner_sql("SELECT password_hash FROM users WHERE email = :e", e=email)
    assert after.password_hash != before.password_hash
    assert "t=2" in after.password_hash
    await login_token(client, email)  # a senha continua valendo


# ------------------------------------------------------------------ token / sessão


def forge(
    payload_overrides: dict | None = None, *, secret: str | None = None, alg: str = ALGORITHM
):
    now = datetime.now(UTC)
    payload = {
        "sub": str(uuid.uuid4()),
        "typ": "access",
        "iat": now,
        "exp": now + timedelta(minutes=5),
    }
    payload.update(payload_overrides or {})
    key = None if alg == "none" else (secret or settings.jwt_secret)
    return jwt.encode(payload, key, algorithm=alg)


async def test_me_without_cookie_is_401(client):
    assert (await client.get("/auth/me")).status_code == 401


async def test_me_with_garbage_cookie_is_401(client):
    assert (await client.get("/auth/me", headers=cookie("isto-nao-e-um-jwt"))).status_code == 401


async def test_me_with_expired_token_is_401(client):
    email = new_email()
    user_id = (await register(client, email)).json()["id"]
    old = datetime.now(UTC) - timedelta(minutes=settings.access_token_minutes + 5)
    token = create_access_token(uuid.UUID(user_id), now=old)
    assert (await client.get("/auth/me", headers=cookie(token))).status_code == 401


async def test_forged_tokens_are_rejected(client):
    email = new_email()
    user_id = (await register(client, email)).json()["id"]
    valid = (await client.get("/auth/me", headers=cookie(forge({"sub": user_id})))).status_code
    assert valid == 200  # o molde do token forjado funciona quando assinado com o segredo certo

    forged = {
        "outro-segredo": forge({"sub": user_id}, secret="outro-segredo-qualquer-0123456789abcdef"),
        "alg-none": forge({"sub": user_id}, alg="none"),
        "tipo-errado": forge({"sub": user_id, "typ": "refresh"}),
        "sub-nao-uuid": forge({"sub": "abc"}),
        "usuario-inexistente": forge(),
    }
    for name, token in forged.items():
        r = await client.get("/auth/me", headers=cookie(token))
        assert r.status_code == 401, name


async def test_token_without_expiration_is_rejected(client):
    user_id = (await register(client, new_email())).json()["id"]
    token = jwt.encode(
        {"sub": user_id, "typ": "access", "iat": datetime.now(UTC)},
        settings.jwt_secret,
        algorithm=ALGORITHM,
    )
    assert (await client.get("/auth/me", headers=cookie(token))).status_code == 401


async def test_logout_clears_cookie(client):
    r = await client.post("/auth/logout")
    assert r.status_code == 204
    set_cookie = r.headers["set-cookie"].lower()
    assert "access_token=" in set_cookie
    assert "max-age=0" in set_cookie


# ------------------------------------------------------------------ vínculos


async def test_me_lists_only_the_users_own_memberships(client, tenants):
    a, b = tenants
    mine, other = new_email("mine"), new_email("other")
    my_id = (await register(client, mine)).json()["id"]
    other_id = (await register(client, other)).json()["id"]

    # vínculos criados pelo dono do schema, com o contexto do tenant (o RLS forçado vale p/ ele)
    engine = create_async_engine(settings.migrations_url, poolclass=NullPool)
    async with engine.begin() as conn:
        for tenant, user, role in [(a, my_id, "owner"), (b, other_id, "admin")]:
            await conn.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant)}
            )
            await conn.execute(
                text("INSERT INTO memberships (tenant_id, user_id, role) VALUES (:t, :u, :r)"),
                {"t": tenant, "u": user, "r": role},
            )
    await engine.dispose()

    mine_resp = await client.get("/auth/me", headers=cookie(await login_token(client, mine)))
    other_resp = await client.get("/auth/me", headers=cookie(await login_token(client, other)))

    assert mine_resp.json()["memberships"] == [
        {"tenant_id": str(a), "slug": "rls-test-a", "name": "A", "role": "owner"}
    ]
    assert other_resp.json()["memberships"] == [
        {"tenant_id": str(b), "slug": "rls-test-b", "name": "B", "role": "admin"}
    ]
