import "server-only";

import { cookies } from "next/headers";
import createClient from "openapi-fetch";

import type { paths } from "./schema";

/** Endereço da API para o código que roda no servidor (variável `API_URL`). */
export const API_URL = process.env.API_URL ?? "http://localhost:8000";

/** Cliente para Server Components em rotas públicas: fala direto com a API, sem cookie. */
export function publicServerApi() {
  return createClient<paths>({ baseUrl: API_URL, cache: "no-store" });
}

/**
 * Cliente para Server Components do painel: repassa o cookie de login do navegador para a API.
 * Só pode ser usado dentro de <Suspense> ou de uma rota dinâmica (lê `cookies()`).
 */
export async function authedServerApi() {
  const cookie = (await cookies()).toString();
  return createClient<paths>({ baseUrl: API_URL, headers: { cookie }, cache: "no-store" });
}
