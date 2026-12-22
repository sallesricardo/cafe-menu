import "server-only";

import { cache } from "react";

import { parseApiError } from "./api/errors";
import { authedServerApi } from "./api/server";

/**
 * Usuário logado e suas cafeterias, lidos da API com o cookie do navegador. `null` = sem sessão válida.
 *
 * `cache()` do React deduplica dentro da mesma requisição: o layout, a página e outros componentes
 * chamam `getMe()` e a API recebe uma única consulta. Lê cookies, então só roda dentro de <Suspense>.
 *
 * Não redireciona de propósito: o layout do painel trata "sem sessão" (ver `SessionExpired`) e as páginas
 * só precisam renderizar nada nesse caso. Falhas da API (que não sejam 401) são lançadas como ApiError
 * e caem no `error.tsx` do painel, sem mandar ninguém para o login por engano.
 */
export const getMe = cache(async () => {
  const api = await authedServerApi();
  const { data, error, response } = await api.GET("/auth/me");
  if (response.status === 401) return null;
  if (!response.ok || !data) throw parseApiError(response.status, error);
  return data;
});
