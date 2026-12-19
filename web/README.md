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

| Comando | O que faz |
| --- | --- |
| `npm run dev` / `build` / `start` | desenvolvimento, build e servidor de produção |
| `npm run lint` · `typecheck` · `test` | ESLint, `next typegen && tsc --noEmit` (o `typegen` gera os tipos de rotas, como `LayoutProps`, que só existiriam depois de um build) e Vitest |
| `npm run smoke:dev` | sobe o `next dev`, acessa as rotas e **falha se o log tiver erro**. Existe porque algumas validações do Cache Components só rodam no modo dev: o `build` passa e o erro só aparece em `npm run dev` |
| `npm run api:generate` | exporta o OpenAPI da API (`openapi.json`) e gera `src/lib/api/schema.d.ts` |
| `npm run api:types` | só regenera os tipos a partir do `openapi.json` atual |
| `npm run api:check` | falha se `schema.d.ts` estiver desatualizado (para o CI) |

`api:generate` chama `python -m app.export_openapi` na pasta `../api`: ative o ambiente virtual da API antes.
**Sempre que uma rota ou um schema da API mudar, rode `npm run api:generate` e faça commit de `openapi.json` e
`schema.d.ts`.** Um teste da API (`test_exported_openapi_in_web_is_up_to_date`) falha se você esquecer.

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
*new-york*, `components.json` na raiz). Para adicionar outros: `npx shadcn@latest add dialog`.

> `AGENTS.md` foi gerado pelo `create-next-app`; é um arquivo de instruções para agentes de IA que o `next dev`
> recria. Manter ou remover é escolha do projeto.
