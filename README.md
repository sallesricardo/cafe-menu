# Cafe Menu (multi-tenant)

Cardápio digital para cafeterias. FastAPI + Next.js 16 + PostgreSQL com RLS por tenant.

## Rodando localmente

```bash
cp .env.example .env
docker compose up -d db

cd api
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload
```

- Docs da API: http://localhost:8000/docs
- Testes: `cd api && alembic upgrade head && pytest` (os testes de modelo usam o banco migrado e revertem tudo ao fim)
- Resetar o banco (reexecuta `db/init`): `docker compose down -v && docker compose up -d db`
- Trocar `DB_VERSION` (versão maior do Postgres) ou qualquer variável `DB_*` do papel/banco exige recriar o volume: `docker compose down -v`

## Papéis do banco
- `DB_USER` (padrão `postgres`): dono do schema; em dev também roda as migrations.
- `DB_CAFE_USER` (padrão `cafe_app`): usado pela API; sem SUPERUSER e sem BYPASSRLS, para o RLS valer.
Os dois são criados/configurados por `db/init/01-roles.sh` + `db/roles.sql`.

## Migrations (Alembic)

Rodam com `DB_USER` (dono do schema), nunca com o papel da API. Sempre dentro de `api/`:

```bash
alembic upgrade head                                   # aplica tudo
alembic revision --autogenerate -m "descricao"         # gera a partir dos modelos (revise o arquivo!)
alembic check                                          # falha se os modelos divergem das migrations
alembic downgrade -1                                   # desfaz a última
alembic upgrade head --sql                             # só imprime o SQL
```
