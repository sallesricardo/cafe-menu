# ADR-003: Frontend e API na mesma origem, com proxy do Next.js

- **Status:** aceita
- **Data:** 2026-12-18

## Contexto

O painel roda no Next.js (porta 3000 em desenvolvimento) e a API no FastAPI (porta 8000). A autenticação
usa um cookie `httpOnly` com `SameSite=Lax` (ADR-002). O navegador precisa enviar esse cookie nas chamadas
à API, e o código que roda no servidor do Next (Server Components) também precisa chamá-la em nome do usuário.

## Decisão

1. **O navegador só fala com o Next.** O `next.config.ts` define um `rewrite` de `/api/:path*` para a API
   (`API_URL`, padrão `http://localhost:8000`). O cliente do navegador (`src/lib/api/client.ts`) usa
   `baseUrl: "/api"`. O cookie nasce e viaja na mesma origem, então **não há CORS** e nada muda em `SameSite=Lax`.
2. **O servidor do Next fala direto com a API** (`src/lib/api/server.ts`), sem passar pelo proxy. Nas rotas
   do painel, `authedServerApi()` repassa o cookie do navegador no cabeçalho `cookie`.
3. **O cliente é tipado a partir do OpenAPI.** `api/app/export_openapi.py` gera `web/openapi.json`;
   `openapi-typescript` gera `src/lib/api/schema.d.ts`; `openapi-fetch` faz as chamadas. O OpenAPI descreve o
   envelope de erro real da API, e `unwrap()` o converte em `ApiError` com `code`, `fields` e `requestId`.
   Dois guardas impedem o desencontro: um teste da API (`test_openapi.py`) falha se `web/openapi.json`
   estiver desatualizado, e `npm run api:check` falha se `schema.d.ts` estiver desatualizado.

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| CORS com credenciais (navegador chama a API direto) | Exige configurar origens permitidas e, em produção com domínios diferentes, `SameSite=None; Secure` ou um domínio pai em comum; mais superfície para erro de segurança. |
| Route Handlers do Next repassando cada chamada | Mais código para o mesmo efeito do `rewrite`. |
| Gerar o cliente por um gerador de SDK completo | Mais pesado do que `openapi-fetch` e esconde o `fetch` que o projeto quer demonstrar. |

## Consequências

- **Positivas:** sem CORS; a API pode ficar em rede privada, sem ser exposta ao navegador; o cookie continua
  `httpOnly` e `SameSite=Lax`.
- **Um salto a mais** no caminho do navegador (o Next entre ele e a API), com um pouco de latência.
- **`API_URL` é lido no build:** o destino do `rewrite` entra no manifesto de rotas, então mudar a URL da
  API exige novo build. O código de servidor (`server.ts`) lê a variável em tempo de execução.
- **API fora do ar:** o proxy do Next responde **500 em texto puro** (observado em teste). Como a API sempre
  responde 500 com o envelope `internal_error`, um 5xx **sem** envelope é tratado no cliente como
  `api_unavailable`.
- **IP do cliente:** a API enxerga a conexão do Next, não a do navegador. O limite de tentativas de login
  (pendente, `todo.md`) precisará receber o IP real do cliente de forma explícita.
- **Uploads grandes** não devem passar pelo proxy; o upload de imagens (Dia 15) usa URL pré-assinada direto
  para o armazenamento.
