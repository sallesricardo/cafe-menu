import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { config, proxy } from "./proxy";

const request = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3000${path}`, { headers: cookie ? { cookie } : {} });

describe("proxy (checagem otimista do painel)", () => {
  it("sem cookie de login redireciona para /login guardando o destino", () => {
    const response = proxy(request("/painel/meu-cafe?aba=itens"));

    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/painel/meu-cafe?aba=itens");
  });

  it("com cookie de login deixa passar (quem valida o token é a API)", () => {
    const response = proxy(request("/painel", "access_token=qualquer-valor"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("outro cookie não vale como sessão", () => {
    expect(proxy(request("/painel", "outro=1")).status).toBe(307);
  });

  it("protege só o painel: /login, /cadastro e a home ficam de fora", () => {
    expect(config.matcher).toEqual(["/painel/:path*"]);
  });
});
