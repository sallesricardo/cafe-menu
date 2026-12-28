# Cafe Menu (multi-tenant)

Cardápio digital para cafeterias. FastAPI + Next.js 16 + PostgreSQL com RLS por tenant.

## Rodando localmente (API)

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
- O token (Dia 6) identifica só o usuário. Nas rotas do painel o tenant virá da URL e será validado pelos vínculos do usuário (Dia 7/8).

## Decisões de arquitetura

- [ADR-001: Isolamento multi-tenant com RLS](docs/adr/0001-isolamento-multitenant-com-rls.md)

## Autenticação

Cookie `access_token` (JWT, httpOnly) emitido no login; senhas em argon2id. Detalhes e limites no [ADR-002](docs/adr/0002-autenticacao-jwt-em-cookie-httponly.md).

| Rota | O que faz |
| --- | --- |
| `POST /auth/register` | cria o usuário (`email`, `password` com 8+ caracteres, `full_name` opcional); com `cafe_name` (e `cafe_slug` opcional) cria também a primeira cafeteria, na mesma transação |
| `POST /auth/login` | valida a senha e define o cookie |
| `POST /auth/logout` | remove o cookie |
| `GET /auth/me` | usuário atual e as cafeterias de que participa |
| `POST /tenants` | (logado) cria uma cafeteria; o usuário vira dono |

Variáveis: `ENVIRONMENT`, `JWT_SECRET`, `ACCESS_TOKEN_MINUTES`, `COOKIE_SECURE` (ver `.env.example`).
Em `ENVIRONMENT=prod` a API não sobe com o segredo padrão. Gere um com
`python -c "import secrets; print(secrets.token_urlsafe(48))"`.

### Cafeterias (`app/services/tenants.py`)

- O endereço (slug) é gerado do nome (`Café São João` → `cafe-sao-joao`; em caso de colisão, `-2`, `-3`...) ou informado pelo usuário (409 se já existir). Segue o mesmo formato exigido pelo banco: minúsculas, números e hífens, de 3 a 63 caracteres (cabe em um subdomínio).
- Endereços reservados (`admin`, `api`, `auth`, `www`...) são recusados, para não colidir com rotas e subdomínios do sistema.
- Cada usuário pode ser dono de até `MAX_OWNED_TENANTS` cafeterias (padrão 3).
- A criação é uma única transação: tenant, contexto de tenant e vínculo de dono. Se algo falhar no cadastro com cafeteria, o usuário também não é criado.

## Painel: acesso por cafeteria (`app/access.py`)

As rotas `/admin/{slug}/...` identificam a cafeteria pela URL e conferem o vínculo do usuário logado a **cada requisição**
(remover alguém da equipe vale na hora). Quem não participa recebe 404, igual a um slug inexistente.

| Papel | Ler o cardápio | Criar, renomear, excluir e reordenar |
| --- | --- | --- |
| `owner` | sim | sim |
| `admin` | sim | sim |
| `staff` | sim | não (403) |

Para proteger uma rota nova: `access: Member` (qualquer participante) ou `access: Manager` (owner/admin); para outro conjunto de papéis, `require_role(...)`.

### Categorias — `/admin/{slug}/categories`

| Método e rota | O que faz |
| --- | --- |
| `GET` | lista, ordenada por posição |
| `POST` `{"name": "..."}` | cria no fim da lista (409 se o nome já existe, sem diferenciar maiúsculas) |
| `PATCH /{id}` `{"name": "..."}` | renomeia |
| `DELETE /{id}` | exclui (204) |
| `PUT /order` `{"ids": [...]}` | define a ordem; precisa conter **todas** as categorias, sem repetição |

Nomes: de 1 a 60 caracteres, sem espaços nas pontas (regra também no banco). A ordem aparece igual no cardápio público.

### Itens e opções — `/admin/{slug}/...`

Leitura: qualquer participante. Escrita: `owner` e `admin`.

| Método e rota | O que faz |
| --- | --- |
| `GET /items` (`?category_id=`) | lista itens com suas opções, na ordem do cardápio (categoria, depois posição do item) |
| `POST /items` | cria no fim da categoria: `category_id`, `name` (1–80), `price_cents`, `description` (até 500, opcional) |
| `GET /items/{id}` | um item com as opções |
| `PATCH /items/{id}` | altera parcialmente; `category_id` move o item para o fim da outra categoria; `description: null` limpa |
| `DELETE /items/{id}` | exclui o item e as opções dele |
| `PUT /categories/{id}/items/order` | ordem dos itens da categoria: precisa conter **todos** os ids dela |
| `POST /items/{id}/options` | `kind` (`size` ou `addon`), `name` (1–60), `price_cents` |
| `PATCH` e `DELETE /items/{id}/options/{option_id}` | altera nome/preço ou remove (o `kind` não muda) |

- **Preço:** inteiro em centavos (`1250` = R$ 12,50), entre 0 e 10.000.000. `12.5` e `"1250"` são recusados.
- **Opções:** `size` é a escolha de um tamanho (no máximo um) e `addon` é um adicional (quantos o cliente quiser). Em ambos, `price_cents` é o valor **somado** ao preço do item. Máximo de 30 opções por item. Tamanhos aparecem antes dos adicionais.
- **Nomes:** únicos por categoria (itens) e por item e tipo (opções), sem diferenciar maiúsculas; conflito dá 409.
- **Excluir categoria:** com itens dentro, retorna 409 (mova ou exclua os itens antes).
- **Integridade no banco:** chaves estrangeiras compostas `(tenant_id, ...)` impedem que um item aponte para a categoria de outra cafeteria, mesmo por SQL direto. A checagem de FK ignora o RLS, por isso isso é necessário.

## Erros, paginação e rastreio

### Formato de erro

Todo erro da API tem o mesmo formato, e o frontend decide o que mostrar pelo `code` (estável), não pelo texto:

```json
{"error": {"code": "slug_taken", "message": "Esse endereço já está em uso", "request_id": "3f2a9c..."}}
```

Erros de validação (422) trazem também `fields`, que aponta onde está o problema (`body.email`, `query.limit`, `path.item_id`) **sem repetir o valor enviado**, que poderia ser uma senha:

```json
{"error": {"code": "validation_error", "message": "Dados inválidos", "request_id": "...",
           "fields": [{"field": "body.password", "code": "string_too_short", "message": "..."}]}}
```

Erros inesperados viram um `500 internal_error` genérico; o detalhe vai só para o log, junto com o `request_id`.

| Status | `code` | Quando |
| --- | --- | --- |
| 401 | `unauthenticated` | sem login, token inválido ou expirado, usuário desativado |
| 401 | `invalid_credentials` | e-mail ou senha incorretos (igual para e-mail inexistente) |
| 403 | `forbidden` | o papel do usuário não permite a ação |
| 403 | `tenant_limit_reached` | limite de cafeterias por conta |
| 404 | `cafe_not_found` | slug inexistente **ou** usuário sem vínculo com a cafeteria |
| 404 | `category_not_found`, `item_not_found`, `option_not_found` | id inexistente (ou de outra cafeteria) |
| 404 | `not_found` | rota inexistente |
| 405 | `method_not_allowed` | método HTTP não suportado na rota |
| 409 | `email_taken` | e-mail já cadastrado |
| 409 | `slug_taken` | endereço informado já está em uso |
| 409 | `slug_unavailable` | não foi possível gerar um endereço a partir do nome; informe um |
| 409 | `category_name_taken`, `item_name_taken`, `option_name_taken` | nome repetido no mesmo contexto |
| 409 | `category_not_empty` | categoria ainda tem itens |
| 409 | `option_limit_reached` | limite de opções por item |
| 422 | `invalid_image` | chave de outro item ou cafeteria, ou arquivo que não é JPEG/PNG/WebP válido |
| 422 | `image_not_uploaded` | confirmação de um arquivo que não chegou ao armazenamento |
| 503 | `storage_unavailable` | armazenamento de imagens fora do ar |
| 422 | `validation_error` | corpo, query ou caminho inválidos (veja `fields`) |
| 422 | `slug_reserved` | endereço reservado pelo sistema |
| 422 | `invalid_order` | a lista de reordenação não tem exatamente todos os ids |
| 500 | `internal_error` | erro inesperado |

Um teste (`test_every_error_code_is_documented_in_the_readme`) falha se um código novo não estiver nesta tabela.
Para levantar um erro esperado no código: `raise AppError(status, "codigo_em_snake_case", "Mensagem em português")`.

### Rastreio (`X-Request-ID`)

Toda resposta traz o cabeçalho `X-Request-ID`, repetido no corpo dos erros e nos logs de erros inesperados. O cliente pode enviar o próprio id
(8 a 64 caracteres: letras, números, `.`, `_`, `-`); valores fora disso são trocados por um id gerado.

### Paginação

Listagens que podem crescer (hoje, os itens do painel) são paginadas por `limit` (1 a 100, padrão 50) e `offset` (0 a 100000):

```json
{"data": [...], "total": 123, "limit": 50, "offset": 0}
```

`total` considera os mesmos filtros, não só a página. A ordenação termina em um desempate único (o id), para as páginas não repetirem nem perderem itens.
Listas pequenas por natureza (categorias, opções de um item) não são paginadas.

### Qualidade

- `cd api && pytest --cov` mede a cobertura (o `pyproject.toml` já configura o coverage para o código assíncrono em greenlets).
- `tests/test_route_guard.py` percorre o OpenAPI e exige 401 sem login em **toda** rota que não esteja na lista de rotas públicas: rota nova nasce protegida.

## Frontend (`web/`)

Next.js 16 + Tailwind 4 + componentes shadcn/ui, com cliente de API tipado a partir do OpenAPI. O navegador fala só com o Next, que repassa `/api/*` para a API
([ADR-003](docs/adr/0003-frontend-na-mesma-origem-via-proxy.md)). Detalhes em [web/README.md](web/README.md).

```bash
# terminal 1: API (com o banco no ar)
cd api && uvicorn app.main:app --reload

# terminal 2: frontend
cd web && cp .env.example .env.local && npm install && npm run dev
```

Mudou uma rota ou schema da API? Rode `npm run api:generate` em `web/` e faça commit de `openapi.json` e `src/lib/api/schema.d.ts`.

Telas: `/login`, `/cadastro`, `/painel` e `/painel/[slug]` (troca de cafeteria no cabeçalho). Proteção do painel: [ADR-004](docs/adr/0004-sessao-e-protecao-do-painel.md). Antes de commitar o frontend: `npm run lint && npm run typecheck && npm test && npm run smoke:dev && npm run smoke:prod`.

## Imagens dos itens

Armazenamento compatível com S3: **SeaweedFS** em desenvolvimento e **Cloudflare R2** em produção (o repositório comunitário do MinIO foi arquivado).

```bash
docker compose up -d db storage
cd api && python -m app.storage_init    # cria o bucket e libera CORS só para o frontend (uma vez)
```

O navegador envia o arquivo **direto ao armazenamento**; a API não recebe os bytes:

1. `POST /admin/{slug}/items/{id}/image/upload-url` com `content_type` e `size` devolve uma URL assinada por 5 minutos (tipo e tamanho fazem parte da assinatura);
2. o navegador faz `PUT` do arquivo nessa URL;
3. `PUT /admin/{slug}/items/{id}/image` com a `key`: a API confere chave, tamanho, tipo e os primeiros bytes, associa ao item e apaga a imagem anterior.

Limites: JPEG, PNG ou WebP, até 2 MB. A chave começa por `tenants/<id>/items/<id>/`; a leitura é pública (é o cardápio), sem listagem nem escrita anônima.
Uploads nunca confirmados ficam órfãos no bucket: em produção, configure uma regra de limpeza.
No R2 use `S3_REGION=auto`, `S3_ENDPOINT` da conta, `S3_PUBLIC_URL` do domínio público do bucket e `WEB_ORIGIN` do site.
