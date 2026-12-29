# Cardápio para cafeterias: frontend

Next.js 16 (App Router, Cache Components), React 19, Tailwind 4 e componentes no estilo shadcn/ui.

## Rodando

```bash
cp .env.example .env.local     # API_URL (padrão: http://localhost:8000)
npm install
npm run dev                    # http://localhost:3000  (a API precisa estar no ar)
```

O navegador chama `/api/...` e o Next repassa para a API (`rewrites` em `next.config.ts`, ADR-003).
`API_URL` é lido no **build**: se mudar, rode `npm run build` de novo.

## Scripts

| Comando                               | O que faz                                                                                                                                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev` / `build` / `start`     | desenvolvimento, build e servidor de produção                                                                                                                                             |
| `npm run lint` · `typecheck` · `test` | ESLint, `next typegen && tsc --noEmit` (o `typegen` gera os tipos de rotas, como `LayoutProps`, que só existiriam depois de um build) e Vitest                                            |
| `npm run smoke:dev`                   | sobe o `next dev`, abre as rotas e **falha se o log tiver erro**. Pega o que só o modo dev valida (a validação "instant" do Cache Components: `Date.now()` instável, segmento descartado) |
| `npm run smoke:prod`                  | `next build` + `next start` e as mesmas verificações. Pega o que só existe no build: por exemplo, um formulário que sai **vazio** no HTML do servidor                                     |
| `npm run api:generate`                | exporta o OpenAPI da API (`openapi.json`) e gera `src/lib/api/schema.d.ts`                                                                                                                |
| `npm run api:types`                   | só regenera os tipos a partir do `openapi.json` atual                                                                                                                                     |
| `npm run api:check`                   | falha se `schema.d.ts` estiver desatualizado (para o CI)                                                                                                                                  |

Os dois smokes se complementam: um defeito de cada tipo passa despercebido no outro (medido). Rode ambos antes de commitar o frontend.
Sem argumentos testam só as rotas públicas e a barreira do painel. Para cobrir o painel logado, informe um usuário já cadastrado (com a API no ar):

```bash
SMOKE_EMAIL=ana@example.com SMOKE_PASSWORD=... SMOKE_SLUG=cafe-central npm run smoke:dev
```

Se a máquina for lenta, aumente a espera pela validação do modo dev com `SMOKE_WAIT_MS` (padrão 8000: a validação escreve no log 4 a 5 s depois da resposta).

`api:generate` chama `python -m app.export_openapi` na pasta `../api`: ative o ambiente virtual da API antes.
**Sempre que uma rota ou um schema da API mudar, rode `npm run api:generate` e faça commit de `openapi.json` e
`schema.d.ts`.** Um teste da API (`test_exported_openapi_in_web_is_up_to_date`) falha se você esquecer.

## Rotas

| Rota                        | O que é                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `/`                         | apresentação, com o estado da API                                                            |
| `/login`                    | entrar (`?next=` volta ao destino; `?expired=1` avisa que a sessão expirou)                  |
| `/cadastro`                 | criar conta, com a primeira cafeteria opcional; já entra no painel                           |
| `/painel`                   | uma cafeteria: abre direto; várias: lista para escolher; nenhuma: pede para criar a primeira |
| `/painel/[slug]`            | painel da cafeteria (o seletor do cabeçalho troca de cafeteria)                              |
| `/painel/[slug]/categorias` | listar, criar, renomear, excluir e reordenar categorias (equipe só vê)                       |
| `/painel/[slug]/itens`      | itens agrupados por categoria, com preço e resumo das opções                                 |
| `/painel/[slug]/itens/novo` | criar item (`?categoria=<id>` já escolhe a categoria)                                        |
| `/painel/[slug]/itens/[id]` | editar o item, gerenciar tamanhos e adicionais e excluir                                     |

Proteção do painel e decisões (proxy otimista, `getMe()`, sessão expirada): [ADR-004](../docs/adr/0004-sessao-e-protecao-do-painel.md).
**Regra para páginas novas do painel:** `const me = await getMe(); if (!me) return null;` (ver o ADR).

## Tela de categorias

`CategoryManager` (`src/components/categories/`) recebe a lista já carregada pelo servidor e o papel do usuário (`canManage`).
Quem gerencia vê alça de arrastar, setas, renomear e excluir; a equipe vê só a lista e um aviso de somente leitura.

- **Reordenar** (arrastando pela alça, pelo teclado ou pelas setas): a tela muda na hora e o salvamento vai por uma **fila**, um pedido por vez,
  sempre com a lista completa (a API exige todos os ids). Se um pedido falhar, os seguintes da fila **não** são enviados e a lista é
  recarregada do servidor; `invalid_order` (alguém mudou a lista em outro lugar) mostra um aviso, não um erro.
  Enquanto a ordem salva, criar, renomear e excluir esperam.
- **Excluir** pede confirmação na própria linha. Categoria com itens (`category_not_empty`) mostra o motivo e não some.
- **Renomear:** Enter salva, Esc cancela; nome igual ao atual não chama a API.
- Categoria que outra pessoa já excluiu (`category_not_found`) some da lista com um aviso, em vez de ficar travada.
- Sessão expirada (`unauthenticated`) em qualquer ação leva ao login com o aviso.
- Acessibilidade: `aria-label` em todos os botões, alça com instruções e anúncios do dnd-kit em português, e região `status` que anuncia as
  mudanças feitas pelas setas.

O gesto de arrastar com o mouse **não é coberto por teste automatizado** (o jsdom não tem layout): os testes cobrem a lógica
(`src/lib/reorder.ts`), a ligação do `onDragEnd` com o salvamento e o caminho pelas setas, que usa o mesmo código. O Playwright (Dia 26) fecha essa lacuna.

## Tela de itens

- **Preço** (`src/lib/money.ts`): a API guarda **centavos em inteiro**; a tela fala em reais. A conversão é feita com texto e inteiros, sem `float`.
  Aceita `12`, `12,5`, `12,50`, `1.234,56`, `R$ 12,50` e, por costume, `12.50`. Ponto seguido de **exatamente 3 dígitos** é milhar (`1.500` = R$ 1.500,00); com 1 ou 2 dígitos é decimal.
  Recusa vazio, negativo, letras, mais de 2 casas e acima de R$ 100.000,00 (o mesmo teto da API). Tudo isso é validado **antes** de chamar a API.
- **Criar** leva à tela de edição, onde se cadastram as opções. **Editar envia só o que mudou** (e não chama a API se nada mudou).
- **Opções:** `Tamanho` (o cliente escolhe um) e `Adicional` (escolhe quantos quiser); o acréscimo é **somado** ao preço do item. Limite de 30 por item, como na API.
- **Lista:** busca todas as páginas da API (100 por vez, até 10 páginas) e avisa se houver mais itens do que os carregados.
- **Equipe (`staff`)** vê a lista, o item e as opções em somente leitura, sem formulários nem botões.
- **Ainda não tem:** reordenar itens dentro da categoria (a API já tem `PUT /categories/{id}/items/order`) e imagens (Dia 15).

## Chamando a API

```ts
// Client Component (navegador): tipado pelo OpenAPI; erros viram ApiError
import { api } from "@/lib/api/client";
import { unwrap } from "@/lib/api/unwrap";

const me = await unwrap(api.GET("/auth/me"));

// Tratar por código, não por texto:
try {
  await unwrap(api.POST("/tenants", { body: { name } }));
} catch (e) {
  if (isApiError(e) && e.is("slug_taken")) setSlugError("Esse endereço já está em uso");
  else if (isApiError(e)) setFieldErrors(e.fieldMessages()); // { email: "...", password: "..." }
}

// Server Component (painel): repassa o cookie de login. Dentro de <Suspense>.
// Os helpers são assíncronos: chamam `await io()`, que declara I/O ao Next (sem isso o modo dev acusa
// "unstable value Date.now() while prerendering", porque o openapi-fetch chama fetch com um Request).
import { authedServerApi } from "@/lib/api/server";
const api = await authedServerApi();
const { data } = await api.GET("/auth/me");
```

Os códigos de erro estão na tabela do README da raiz.

## Componentes

`src/components/ui/` tem `button`, `input`, `label`, `card` e `alert` no formato do shadcn/ui (estilo
_new-york_, `components.json` na raiz). Para adicionar outros: `npx shadcn@latest add dialog`.

> `AGENTS.md` foi gerado pelo `create-next-app`; é um arquivo de instruções para agentes de IA que o `next dev`
> recria. Manter ou remover é escolha do projeto.
