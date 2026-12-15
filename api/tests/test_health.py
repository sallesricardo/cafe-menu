from httpx import ASGITransport, AsyncClient

from app.config import settings
from app.main import app


async def test_health():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        r = await c.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


async def test_api_role_cannot_bypass_rls():
    """Requer o Postgres do docker compose no ar."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        r = await c.get("/health/db")
    body = r.json()
    assert r.status_code == 200
    assert body["role"] == settings.db_cafe_user
    assert body["superuser"] is False
    assert body["bypass_rls"] is False
