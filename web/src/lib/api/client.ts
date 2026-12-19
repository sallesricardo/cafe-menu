import createClient from "openapi-fetch";

import type { paths } from "./schema";

/**
 * Cliente para o navegador (Client Components). Chama `/api/...` na mesma origem; o Next repassa
 * para a API (ver `rewrites` em next.config.ts), então o cookie de login vai junto sem CORS.
 * Todos os caminhos e corpos são tipados a partir do OpenAPI: `api.GET("/auth/me")`.
 */
export const api = createClient<paths>({ baseUrl: "/api", credentials: "same-origin" });
