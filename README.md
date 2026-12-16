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
python -m app.seed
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

## Multi-tenant e RLS

- `tenants` e `users` são tabelas globais. Tudo que pertence a uma cafeteria tem `tenant_id` e RLS.
- A API define o tenant em cada transação com `set_config('app.tenant_id', ..., true)`; sem isso as
  consultas não retornam nada (falha fechada).
- **Tabela nova de tenant:** use o mixin `TenantOwned` no modelo e, na migration (o autogenerate não cria policies), adicione:

```python
op.execute("ALTER TABLE minha_tabela ENABLE ROW LEVEL SECURITY")
op.execute("ALTER TABLE minha_tabela FORCE ROW LEVEL SECURITY")
op.execute("""
    CREATE POLICY tenant_isolation ON minha_tabela
        USING (tenant_id = (SELECT app_tenant_id()))
        WITH CHECK (tenant_id = (SELECT app_tenant_id()))
""")
```

- `tests/test_rls.py` falha se alguma tabela com `tenant_id` ficar sem RLS (exceção temporária: `memberships`).
- Testes de isolamento devem conectar com `settings.database_url` (papel da API), nunca com a conexão das migrations.

### Como o tenant chega ao banco (`app/tenancy.py`)

- Rotas públicas: `/t/{slug}/...` usam a dependência `TenantSession`, que busca o tenant pelo slug
  (tabela global), executa `set_config('app.tenant_id', ..., true)` e entrega uma sessão com RLS ativa.
  Experimente: `GET /t/cafe-central/categories` e `GET /t/padaria-sol/categories` (após o seed).
- Os endpoints **não** fazem `commit`: a dependência faz ao fim da requisição (e rollback em caso de erro).
- Se um endpoint chamar `session.commit()` no meio, o contexto é reaplicado na transação seguinte (listener `after_begin`).
- Nos modelos e consultas não existe `WHERE tenant_id = ...`: quem filtra é o RLS. Não adicione.
- No Dia 6, o tenant das rotas do painel passa a vir do JWT (nova dependência no mesmo molde).

## Decisões de arquitetura

- [ADR-001: Isolamento multi-tenant com RLS](docs/adr/0001-isolamento-multitenant-com-rls.md)
