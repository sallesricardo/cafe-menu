import "server-only";

import { cookies } from "next/headers";
import { io } from "next/cache";
import createClient from "openapi-fetch";

import type { paths } from "./schema";

/** Endereço da API para o código que roda no servidor (variável `API_URL`). */
export const API_URL = process.env.API_URL ?? "http://localhost:8000";

/** Endereço público do cardápio (o QR code aponta para cá). Mesmo valor que a API usa (WEB_PUBLIC_URL). */
export const WEB_PUBLIC_URL = (process.env.WEB_PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");

// Por que `await io()` nos dois helpers: o openapi-fetch chama o `fetch` com um objeto `Request`, e o
// `fetch` instrumentado do Next lê o relógio nesse caso. Com Cache Components isso é um erro no modo dev
// ("unstable value Date.now() while prerendering") se o componente não declarar que faz I/O. `io()`
// declara isso e mantém a chamada fora do HTML estático, que é o que queremos para dados da API.
// Medido: `fetch("url")` sozinho não dispara o erro; `fetch(new Request("url"))` dispara.

/** Cliente para Server Components em rotas públicas: fala direto com a API, sem cookie. */
export async function publicServerApi() {
  await io();
  return createClient<paths>({ baseUrl: API_URL, cache: "no-store" });
}

/**
 * Cliente para Server Components do painel: repassa o cookie de login do navegador para a API.
 * Só pode ser usado dentro de <Suspense> ou de uma rota dinâmica (lê `cookies()`).
 */
export async function authedServerApi() {
  await io();
  const cookie = (await cookies()).toString();
  return createClient<paths>({ baseUrl: API_URL, headers: { cookie }, cache: "no-store" });
}
