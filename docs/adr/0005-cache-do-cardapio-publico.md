# ADR-005: Cache do cardápio público e invalidação

- **Status:** aceita
- **Data:** 2026-12-28

## Contexto

O cardápio público é lido por muitas pessoas e muda pouco. Servi-lo a cada visita consultaria a API
inteira. Ao mesmo tempo, quando a cafeteria muda um preço ou um item, a mudança precisa aparecer.

## Decisão

1. **Leitura em cache.** `getMenu(slug)` (`web/src/lib/menu.ts`) usa `"use cache"`, com uma tag por
   cafeteria (`menu:<slug>`). Não lê cookies nem parâmetros: o resultado é o mesmo para qualquer visitante.
2. **Perfil `max`** (`cacheLife("max")`): o Next serve a versão em cache enquanto busca a nova em segundo
   plano. Nenhuma visita espera pela API.
3. **Invalidação pela API.** As rotas que mudam o cardápio marcam a sessão (`menu_changed`). O aviso ao
   frontend sai **depois do commit** (`auth_context`), para que o cache nunca seja recriado com dados não
   salvos. O envio é `POST /api/revalidate` com o segredo `REVALIDATE_SECRET`, e o Next chama `revalidateTag`.
4. **Melhor esforço.** Se o frontend estiver fora do ar, a escrita continua válida. A falha vai para o log
   e a mudança aparece quando o cache expirar.
5. **Segredo ausente é visível.** Sem `REVALIDATE_SECRET`, a API registra um aviso no log em vez de desligar
   o disparo em silêncio.

## Comportamento medido

- A leitura do cardápio muda na **segunda visita** após salvar uma alteração, com a configuração de produção.
- Com perfil longo (1 hora), `revalidateTag` muda a leitura imediatamente após o `POST`, sem depender de
  expiração. Isso prova que a invalidação funciona no Next.
- O pedido de revalidação sai da API e chega ao Next com resposta 200 (captura de rede).

## Limites conhecidos

- **Defasagem de uma visita.** Com `max`, a visita que dispara a invalidação ainda pode receber a versão
  antiga. Para zerar essa defasagem, trocar para `{ expire: 0 }`, ao custo de uma espera para quem visita
  logo após a mudança.
- **Status 404 de slug inexistente.** A página responde **200** com a tela de não encontrado. Com Cache
  Components, a leitura de `params` precisa ficar dentro de `<Suspense>` (senão o build falha), e nesse caso
  o `notFound()` roda depois do cabeçalho HTTP. Não há correção sem quebrar o build.
- **O aviso não é confirmado pela API.** O disparo é fire-and-forget; a API não sabe se o Next processou.
  A verificação de que a revalidação foi executada depende de medição externa.
- **Medição de invalidação não foi repetida com teste automatizado.** Os testes cobrem o disparo, o
  segredo, a ordem depois do commit e a falha do frontend. O efeito visível no Next foi medido à mão.
