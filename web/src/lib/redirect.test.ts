import { describe, expect, it } from "vitest";

import { DEFAULT_AFTER_LOGIN, safeNext } from "./redirect";

describe("safeNext", () => {
  it.each(["/painel", "/painel/meu-cafe", "/painel/meu-cafe?aba=itens", "/painel#topo", "/"])(
    "aceita o caminho interno %s",
    (value) => {
      expect(safeNext(value)).toBe(value);
    },
  );

  it.each([
    ["site externo", "https://site-malicioso.com"],
    ["sem protocolo (//host)", "//site-malicioso.com/painel"],
    ["barra invertida (/\\host)", "/\\site-malicioso.com"],
    ["javascript:", "javascript:alert(1)"],
    ["caminho relativo", "painel"],
    ["vazio", ""],
    ["só espaços", "   "],
    ["quebra de linha (CRLF)", "/painel\r\nSet-Cookie: x=1"],
    ["tabulação", "/pai\tnel"],
    ["byte nulo", "/painel\u0000"],
  ])("recusa %s", (_nome, value) => {
    expect(safeNext(value)).toBe(DEFAULT_AFTER_LOGIN);
  });

  it("usa o padrão quando não há parâmetro", () => {
    expect(safeNext(null)).toBe("/painel");
    expect(safeNext(undefined)).toBe("/painel");
  });

  it("aceita outro destino padrão", () => {
    expect(safeNext("https://x.com", "/inicio")).toBe("/inicio");
  });
});
