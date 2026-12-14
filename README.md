# Cafe Menu (multi-tenant)

Cardápio digital para cafeterias. FastAPI + Next.js 16 + PostgreSQL com RLS por tenant.

## Rodando localmente

```bash
cp .env.example .env
docker compose up -d db

cd api
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload
```

- Docs da API: http://localhost:8000/docs
- Testes: `cd api && pytest`
- Resetar o banco (reexecuta `db/init`): `docker compose down -v && docker compose up -d db`

## Papéis do banco
- `cafe_owner`: dono do schema, usado só pelas migrations.
- `cafe_app`: usado pela API; sem SUPERUSER e sem BYPASSRLS, para o RLS valer.
