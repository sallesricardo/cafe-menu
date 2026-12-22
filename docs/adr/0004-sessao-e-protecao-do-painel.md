# ADR-004: Sessão e proteção do painel no frontend

- **Status:** aceita
- **Data:** 2026-12-19

## Contexto

O painel (`/painel/...`) só pode ser visto por quem está logado, e cada pessoa só enxerga as cafeterias de que
participa. A autoridade sobre isso é a API (ADR-002 e ADR-003); o frontend precisa barrar cedo, mostrar o estado
certo e não depender de nada que o navegador possa forjar. O Next 16 com Cache Components impõe regras sobre onde
dados de requisição (cookie, parâmetros) podem ser lidos.

## Decisão

1. **Duas camadas, só uma decide.** O `proxy.ts` faz uma checagem **otimista**: sem cookie `access_token`,
   redireciona (307) para `/login?next=<destino>` antes de renderizar. Com o cookie, deixa passar sem saber se
   ele ainda vale. Quem decide é o layout do painel, que pergunta à API (`getMe()`, que chama `GET /auth/me`),
   e a própria API, que confere o token em toda requisição. Nenhuma regra de permissão fica no `proxy.ts`.
2. **`getMe()` com `cache()` do React:** layout e páginas chamam, e a API recebe uma consulta por requisição.
   Lê cookies, então roda dentro de `<Suspense>`: o esqueleto do painel sai na hora e o resto chega por streaming.
3. **Sessão que a API não aceita mais** (token vencido, usuário desativado): o layout mostra "Sua sessão expirou"
   e leva ao login por redirecionamento **no cliente** (`/login?expired=1`, com aviso na tela). Não usa
   `redirect()` no servidor. Falhas da API que não sejam 401 não são tratadas como sessão expirada: viram
   erro e caem no `error.tsx` do painel.
4. **Regra para páginas do painel:** `const me = await getMe(); if (!me) return null;`. O layout continua
   renderizando os filhos mesmo sem sessão; as páginas devolvem `null`.
5. **A cafeteria ativa vem da URL** (`/painel/[slug]`), conferida contra a lista de vínculos do usuário
   (`notFound()` se não participa, igual ao 404 da API). O seletor do cabeçalho só navega para outra URL.
   Nada guarda "cafeteria atual" em cookie ou `localStorage`.
6. **`?next=` só aceita caminhos internos** (`safeNext`): recusa `https://...`, `//host`, `/\host`,
   `javascript:` e caracteres de controle. É lido no envio do formulário, não na renderização.
7. **Formulários vêm prontos no HTML do servidor.** `useSearchParams()` não pode envolver o formulário: no build
   estático o servidor entregaria um placeholder e o formulário só existiria depois que o JavaScript carregasse.

## Alternativas consideradas

| Alternativa | Por que não |
| --- | --- |
| `redirect("/login")` no layout quando a sessão é inválida | Funciona no navegador, mas a validação "instant" do modo dev trata o redirecionamento como erro de renderização e polui o log. |
| `export const instant = false` nas páginas do painel | Cala o aviso, mas desliga a validação também para sessões válidas, onde ela é útil. |
| `proxy.ts` validando o token chamando a API | Uma chamada de rede a mais em toda navegação, e a documentação do Next recomenda que o proxy faça só a checagem barata. |
| Guardar a cafeteria atual no cliente | Pode ficar desatualizada (vínculo removido, outra aba); a URL já é a fonte da verdade e permite favoritar e compartilhar. |

## Consequências

- Uma consulta a `/auth/me` por navegação no painel. Se pesar, o guia do Next sobre `use cache: private`
  permite reaproveitar o usuário no navegador; não foi feito porque os vínculos podem mudar.
- A regra do item 4 não é imposta pelo compilador. Quem a vigia é o `npm run smoke:dev`, que abre cada rota do
  painel com um token inválido e falha se o log tiver erro.
- Dois modos de verificação, porque cada um enxerga o que o outro não: `smoke:dev` pega as validações que só
  existem no modo dev (`Date.now()`, segmento descartado), e `smoke:prod` pega o que só existe no build
  (formulário vazio no HTML). Foi medido: o defeito do item 7 passa no `smoke:dev` e falha no `smoke:prod`.
- Sem JavaScript, a tela de sessão expirada mostra o link "Entrar novamente", mas não redireciona sozinha.
- O cookie continua `httpOnly`: o JavaScript do navegador nunca lê o token. Quem sabe quem está logado é o
  servidor, via `getMe()`.
