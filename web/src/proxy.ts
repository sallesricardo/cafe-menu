import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/session";

/**
 * Primeira barreira do painel: sem cookie de login, redireciona para /login (com HTTP de verdade,
 * antes de renderizar qualquer coisa) guardando para onde o usuário queria ir.
 *
 * É uma checagem OTIMISTA: só vê se o cookie existe, não se ele ainda vale. Quem decide de verdade é o
 * layout do painel, que pergunta à API (`getMe()` em src/lib/auth.ts; sem sessão válida mostra
 * `SessionExpired`), e a própria API, que confere
 * o token em toda requisição. Não coloque regra de permissão aqui.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/painel/:path*"] };
