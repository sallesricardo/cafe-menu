# TODO — Cardápio SaaS para cafeterias

FastAPI + Next.js 16 + PostgreSQL (multi-tenant com RLS).
Ritmo: 1 a 2 h por dia, 5 dias por semana, 6 semanas (30 dias).

> Dica: ao fim de cada sessão, anote aqui o próximo passo. Se uma semana atrasar, corte a Semana 5: o MVP já está completo ao fim da Semana 4.

## Escopo do MVP

- **Entra:** vários tenants (cafeterias), painel admin, categorias, itens com preço, foto e opções, cardápio público por link e QR code.
- **Fica para depois:** pedidos, pagamento, comanda.

## Decisões já tomadas

- [x] PostgreSQL 18 (`DB_VERSION` no `.env`), volume montado em `/var/lib/postgresql`
- [x] Variáveis `DB_*` no `.env`, lidas pelo docker compose e pela API
- [x] `DB_USER` roda as migrations (superusuário em dev, dono do schema em produção)
- [x] A API conecta como `DB_CAFE_USER` (sem `SUPERUSER` e sem `BYPASSRLS`)
- [x] Auth: o JWT identifica só o usuário; o tenant ativo vem da URL e é validado pelos vínculos (`memberships`)
- [x] Excluir categoria com itens: o banco recusa (FK composta) e a API responde 409
- [x] Dia 11: CORS não será necessário: o Next faz proxy de `/api/*` na mesma origem (ADR-003). CSRF segue coberto por `SameSite=Lax`
- [ ] Antes do deploy: limite de tentativas de login (rate limit); a API vê o IP do Next, então o IP real do cliente precisa ser repassado (ADR-003)
- [ ] Provisionamento de produção: criar o papel da API e os privilégios padrões (reaproveitar `db/roles.sql`)

---

## Semana 1 — Fundação e RLS

- [x] **Dia 1 (seg):** monorepo (`/api`, `/web`), Docker Compose com Postgres, esqueleto do FastAPI
  - [x] `docker compose up -d db` sobe o banco saudável
  - [x] `pytest` passa nos dois testes
  - [x] `/docs` abre e `/health/db` mostra o papel da API com `bypass_rls: false`
  - [x] Primeiro commit feito
- [x] **Dia 2 (ter):** SQLAlchemy async, Alembic, tabelas `tenants`, `users`, `memberships`
  - [x] `alembic upgrade head` cria as 3 tabelas (+ `alembic_version`)
  - [x] `alembic check` sem diferenças e `alembic downgrade base` funciona
  - [x] `pytest` passa (inclui os testes de modelo)
  - [x] Commit com a migration `0001`
- [x] **Dia 3 (qua):** papel da API no banco, RLS e `FORCE ROW LEVEL SECURITY` em uma tabela de teste
  - [x] `alembic upgrade head` aplica a migration `0002` (função `app_tenant_id()`, tabela `categories`, policy)
  - [x] `pytest` passa, incluindo `tests/test_rls.py` (conexão como papel da API)
  - [x] Conferir no `psql`: `\d+ categories` mostra "forced row security enabled"
  - [x] Commit com a migration `0002`
- [x] **Dia 4 (qui):** dependência do FastAPI que define `app.tenant_id` por transação (`set_config`)
  - [x] `python -m app.seed` cria 2 cafeterias de demonstração (rodar 2x não duplica)
  - [x] `GET /t/cafe-central/categories` e `/t/padaria-sol/categories` devolvem listas diferentes; slug inexistente dá 404
  - [x] `pytest` passa (inclui `tests/test_tenant_context.py` com 60 requisições concorrentes)
  - [x] Commit com `app/tenancy.py`
- [x] **Dia 5 (sex):** testes de isolamento (tenant A não lê, não escreve e não atualiza dados do B, usando a conexão do papel da API) e ADR-001
  - [x] `pytest` passa (inclui `tests/test_isolation.py`)
  - [x] Ler o ADR-001 em `docs/adr/` e conferir se reflete o que foi construído
  - [x] Commit da Semana 1 e tag `semana-1`
  - [ ] (opcional) banco `cafe_test` separado para os testes

## Semana 2 — Auth e API do cardápio

- [x] **Dia 6 (seg):** registro e login com JWT em cookie httpOnly (senhas em argon2)
  - [x] `alembic upgrade head` aplica a `0003` (policies de `memberships`) e `alembic check` sem diferenças
  - [x] `pytest` passa (inclui `test_auth.py` e `test_memberships_rls.py`)
  - [x] No `/docs`: registrar, fazer login e chamar `GET /auth/me` (o cookie vai junto automaticamente)
  - [x] Definir `JWT_SECRET` no seu `.env` (copie de `.env.example`)
  - [x] Commit com a migration `0003` e o ADR-002
- [x] **Dia 7 (ter):** criar tenant no cadastro, com o usuário como dono
  - [x] `pytest` passa (inclui `test_tenant_creation.py`)
  - [x] No `/docs`: `POST /auth/register` com `cafe_name`, login e `GET /auth/me` mostrando a cafeteria como `owner`
  - [x] `POST /tenants` cria uma segunda cafeteria; slug `admin` dá 422
  - [x] Adicionar `MAX_OWNED_TENANTS` ao seu `.env` (copie de `.env.example`)
  - [x] Commit com `app/services/tenants.py`
- [x] **Dia 8 (qua):** CRUD de categorias, com ordenação
  - [x] `alembic upgrade head` aplica a `0004` e `alembic check` não acusa diferenças
  - [x] `pytest` passa (inclui `test_admin_categories.py`)
  - [x] No `/docs` (logado): criar 3 categorias, reordenar com `PUT /admin/{slug}/categories/order` e conferir em `GET /t/{slug}/categories`
  - [x] Conferir: um usuário sem vínculo recebe 404 e a equipe (`staff`) recebe 403 ao escrever
  - [x] Commit com `app/access.py` e a migration `0004`
- [x] **Dia 9 (qui):** CRUD de itens e opções
  - [x] `alembic upgrade head` aplica a `0005` e `alembic check` não acusa diferenças
  - [x] `pytest` passa (inclui `test_items_crud.py`, `test_items_changes.py`, `test_options.py` e `test_items_isolation.py`)
  - [x] No `/docs` (logado): criar um item, adicionar um tamanho e um adicional, ver o item com as opções e tentar excluir a categoria (409)
  - [x] Conferir um preço inválido (`12.5`) dando 422
  - [x] Commit com a migration `0005` e `app/routers/admin_items.py`
- [x] **Dia 10 (sex):** testes de API, paginação e erros padronizados
  - [x] `pytest --cov` passa e a cobertura de `app/` fica em ~99%
  - [x] No `/docs`: provocar um 401, um 409 e um 422 e conferir o formato `{"error": {"code", "message", "request_id"}}`
  - [x] `GET /admin/{slug}/items?limit=2&offset=2` devolve `data`, `total`, `limit`, `offset`
  - [x] Ler a tabela de códigos de erro do README (o frontend da Semana 3 vai depender dela)
  - [x] Commit da Semana 2 e tag `semana-2`

## Semana 3 — Painel admin (Next.js 16)

- [x] **Dia 11 (seg):** setup do Next 16, Tailwind, shadcn/ui, cliente de API tipado (OpenAPI → TypeScript)
  - [x] `cd web && npm install` e `npm run dev` abrem http://localhost:3000 com o estado da API "online" (API no ar)
  - [x] `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` passam
  - [x] `npm run smoke:dev` passa (sobe o `next dev` e falha se o log tiver erro; rode também antes de cada commit do frontend)
  - [x] `npm run dev` e o navegador em http://localhost:3000 sem erros no terminal
  - [x] `npm run api:check` passa; depois de mudar uma rota da API, `npm run api:generate` atualiza os tipos
  - [x] Pelo navegador: `http://localhost:3000/api/health` devolve `{"status":"ok"}` (proxy funcionando)
  - [x] Ler o ADR-003 (proxy na mesma origem em vez de CORS)
  - [x] Commit com `web/` (inclui `package-lock.json`) e `api/app/export_openapi.py`
- [x] **Dia 12 (ter):** login, layout protegido e troca de tenant, se o usuário tiver mais de um
  - [x] `npm test` passa (89 testes) e `npm run lint`, `typecheck` e `build` também
  - [x] `npm run smoke:dev` e `npm run smoke:prod` passam; com `SMOKE_EMAIL`, `SMOKE_PASSWORD` e `SMOKE_SLUG` (usuário já cadastrado, API no ar) cobrem também o painel logado
  - [x] No navegador: criar conta com cafeteria e cair no painel; sair; entrar de novo; abrir `/painel/<slug>` deslogado e voltar a ele depois do login (`?next=`)
  - [x] No navegador, com uma conta com 2 cafeterias: trocar de cafeteria pelo seletor do cabeçalho
  - [x] No navegador, com uma conta sem cafeteria: ver "Crie sua primeira cafeteria" e criar uma
  - [x] Ler o ADR-004 (por que a sessão expirada não usa `redirect()` e por que há dois smokes)
  - [x] Commit da tela de login e do painel
- [x] **Dia 13 (qua):** tela de categorias, com reordenação por arrastar
  - [x] `npm install` (nova dependência: `@dnd-kit`), depois `npm test` (137 testes), `lint`, `typecheck` e `build`
  - [x] `npm run smoke:dev` e `npm run smoke:prod` passam (com `SMOKE_*` cobrem também `/painel/<slug>/categorias`)
  - [x] No navegador, como dono: criar uma categoria; renomear (Enter salva, Esc cancela); **arrastar** pela alça e recarregar a página (a ordem fica)
  - [x] No navegador, só com o teclado: Tab até a alça, Espaço, setas, Espaço; e também pelas setas dos botões
  - [x] No navegador: tentar criar uma categoria com nome repetido (aparece no campo) e excluir uma que tem itens (a API responde `category_not_empty`; hoje só dá para testar pela API ou pelo `/docs`)
  - [x] No navegador, como equipe (`staff`): lista somente leitura, sem alça nem botões
  - [x] Abrir duas abas, reordenar em uma e depois na outra: a segunda recarrega e avisa
  - [x] Commit da tela de categorias
- [x] **Dia 14 (qui):** tela de itens (formulário, validação, opções)
  - [x] Sem dependência nova neste dia: `npm test` (260 testes), `lint`, `typecheck` e `build`
  - [x] `npm run smoke:dev` e `npm run smoke:prod` passam (com `SMOKE_*` abrem `/itens`, `/itens/novo` e a edição de um item, se a cafeteria tiver algum)
  - [x] No navegador, como dono: criar um item com preço `9,50` e ver `R$ 9,50` na lista; editar só o preço e salvar; salvar de novo sem mudar nada (avisa que não há alteração)
  - [x] No navegador: adicionar um tamanho (`Grande`, acréscimo `4`) e um adicional (`Chantilly`, `2,00`); editar o acréscimo; excluir uma opção
  - [x] No navegador: testar preços `12,5`, `1.234,56`, `12.50`, `abc`, `12,345` e `100000,01` (os três últimos devem ser recusados com mensagem)
  - [x] No navegador: nome repetido na mesma categoria aparece no campo do nome; excluir um item pede confirmação
  - [x] No navegador, como equipe (`staff`): lista, item e opções somente leitura
  - [x] Olhar a lista de itens com a página aberta em duas abas (excluir um item numa aba e abrir o item na outra mostra "não encontrado")
  - [x] Commit da tela de itens
- [ ] **Dia 15 (sex):** upload de imagem com URL pré-assinada (MinIO local, R2 em produção)
  - [ ] Trocar MinIO por **SeaweedFS** (o MinIO comunitário foi arquivado): `docker compose up -d db storage` e `cd api && python -m app.storage_init`
  - [ ] `alembic upgrade head` aplica a `0006` (`image_key`) e `alembic check` não acusa diferenças
  - [ ] `pytest` passa (305 testes, com o SeaweedFS no ar; sem ele, os testes contra o S3 são pulados)
  - [ ] `npm test` (269), `lint`, `typecheck`, `build`; `api:check` em dia (`npm run api:generate` após mudar a API)
  - [ ] No navegador, como dono: adicionar foto a um item, ver a miniatura na lista, trocar e remover; uma imagem de 3 MB ou um `.gif` é recusada antes de enviar
  - [ ] Commit com `storage.py`, `services/images.py`, a migration `0006`, o `docker-compose.yml` com o serviço `storage`, e o frontend

## Semana 4 — Cardápio público

- [x] **Dia 16 (seg):** rota `/[slug]` com renderização no servidor e cache (`proxy.ts` para resolver o tenant)
- [x] **Dia 17 (ter):** layout mobile-first, categorias fixas no topo, busca
- [x] **Dia 18 (qua):** tema por cafeteria (cores, logo, capa)
- [x] **Dia 19 (qui):** QR code por cafeteria, com download em PNG e PDF
- [x] **Dia 20 (sex):** SEO (metadados, Open Graph) e revalidação ao publicar

**Marco: MVP completo.**

## Semana 5 — Recursos que dão diferencial (opcional)

- [x] **Dia 21 (seg):** disponibilidade do item (esgotado) e itens em destaque
- [ ] **Dia 22 (ter):** horários de funcionamento e aviso de "fechado"
- [ ] **Dia 23 (qua):** i18n pt/en no cardápio público
- [ ] **Dia 24 (qui):** contagem simples de visualizações por item e painel de métricas
- [ ] **Dia 25 (sex):** domínio personalizado ou subdomínio por tenant (pode virar só ADR, se apertar)

## Semana 6 — Qualidade e entrega

- [ ] **Dia 26 (seg):** E2E com Playwright (login → criar item → ver no cardápio público)
- [ ] **Dia 27 (ter):** CI no GitHub Actions (lint, pytest, build, E2E)
- [ ] **Dia 28 (qua):** deploy (Next na Vercel, API e Postgres em um provedor à sua escolha) e seed com 2 cafeterias fictícias
- [ ] **Dia 29 (qui):** README com diagrama de arquitetura, decisões e como rodar localmente
- [ ] **Dia 30 (sex):** vídeo curto de demonstração e revisão final

---

## Notas e próximos passos

- Próximo passo: _(preencha ao fim de cada sessão)_

## Dia 17: verificado no navegador

- Medido em 375 px com toque (Chromium headless): sem overflow horizontal, busca com 16 px (sem zoom no iPhone), alvos de toque de 44 px, busca fixa no topo ao rolar, seção aberta por categoria sem ficar escondida atrás da faixa fixa.
- Busca: sem acento e sem caixa, por nome e descrição; contagem acessível (`role=status`); botão limpar e Escape.
- Tema por cafeteria (cores, logo, capa) é o Dia 18.

## Dia 18: verificado

- API: cor, logo e capa no tenant (migration 0007, com constraint de formato no banco), rotas `/admin/{slug}/branding`, tema no `GET /t/{slug}/menu`. Chaves de logo e capa presas ao tenant e ao tipo; troca e remoção apagam o arquivo antigo; mudança revalida o cardápio. 358 testes, quatro mutações pegas.
- Web: contraste WCAG (texto preto ou branco, o que tiver mais contraste); cardápio com a cor, capa e logo; painel em `/painel/[slug]/aparencia`. Medido no navegador em 375 px: categorias com a cor da marca, texto branco, sem overflow.
- Nota: a checagem de cor dentro do `saveColor` é uma segunda camada; o botão já a impede pela interface.

## Dia 19: verificado

- API: QR padrão (não Micro QR, que câmeras de celular nem sempre leem), PNG e PDF vetorial com o nome da cafeteria e o endereço. Downloads só para participantes; sem login, 401. Decodificado com zbarimg: PNG e PDF abrem `WEB_PUBLIC_URL/<slug>`. Orientação dos três marcadores verificada, e as mutações de espelhamento, rotação e Micro QR são pegas.
- Web: tela `/painel/[slug]/qrcode` com prévia, downloads pelo proxy (cookie junto) e o endereço impresso. Ponta a ponta medida em produção.
- Recomendação de impressão: pelo menos 3 cm, com margem branca.

## Dia 20: verificado

- Metadados por cafeteria: título, descrição com contagem de itens, canônica, Open Graph e Twitter (card grande quando há capa ou logo). Dados estruturados `CafeOrCoffeeShop` com menu, seções e preços em BRL.
- Endereço inexistente responde 200 por limitação do Next (Dia 16), então leva `noindex`. Painel tem `noindex`; `robots.txt` libera o cardápio e bloqueia as áreas privadas.
- JSON-LD escapado: um nome de item com `</script>` não quebra o bloco. Mutação do escape é pega pelos testes.
- Revalidação ao salvar: já existe desde o Dia 16. A descrição muda na segunda visita após a alteração, como o restante do cache (ADR-005).
- Sitemap não foi feito: exigiria listar as cafeterias publicamente, uma decisão de produto.

## Dia 21: verificado

- API: `available` e `featured` no item (migration 0008, padrão disponível e sem destaque, linhas antigas preservadas). Esgotado continua no cardápio; alteração parcial não mexe no outro campo; nulo e tipo errado dão 422; equipe não altera; alteração revalida o cardápio. Mutações pegas nos dois pontos.
- Web: seção "Destaques" no topo (some durante a busca), selo "Esgotado" no cartão e na lista do painel, checkboxes no formulário, schema.org com `InStock`/`OutOfStock`. Medido em 375 px: sem overflow, sem erros.

