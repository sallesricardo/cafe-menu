"""Dados de demonstração: `python -m app.seed` (idempotente).

Usa a conexão das migrations (DB_USER) e, mesmo assim, define o contexto de tenant antes
de inserir categorias: com o dono do schema sem superusuário (produção), o RLS forçado
também vale para ele.
"""

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import settings

DEMO = {
    "cafe-central": ("Café Central", ["Cafés quentes", "Cafés gelados", "Doces"]),
    "padaria-sol": ("Padaria Sol", ["Pães", "Salgados"]),
}


async def main() -> None:
    engine = create_async_engine(settings.migrations_url)
    async with engine.begin() as conn:
        for slug, (name, categories) in DEMO.items():
            await conn.execute(
                text(
                    "INSERT INTO tenants (slug, name) VALUES (:slug, :name) "
                    "ON CONFLICT (slug) DO NOTHING"
                ),
                {"slug": slug, "name": name},
            )
            tenant_id = (
                await conn.execute(text("SELECT id FROM tenants WHERE slug = :s"), {"s": slug})
            ).scalar_one()
            await conn.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)}
            )
            for position, category in enumerate(categories):
                await conn.execute(
                    text(
                        "INSERT INTO categories (name, position) VALUES (:n, :p) "
                        "ON CONFLICT (tenant_id, lower(name)) DO NOTHING"
                    ),
                    {"n": category, "p": position},
                )
    await engine.dispose()
    print(f"Seed ok: {', '.join(DEMO)}")


if __name__ == "__main__":
    asyncio.run(main())
