from app.config import settings


async def test_health(client):
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


async def test_api_role_cannot_bypass_rls(client):
    """Requer o Postgres do docker compose no ar."""
    r = await client.get("/health/db")
    body = r.json()
    assert r.status_code == 200
    assert body["role"] == settings.db_cafe_user
    assert body["superuser"] is False
    assert body["bypass_rls"] is False
