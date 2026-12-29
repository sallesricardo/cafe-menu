import { describe, expect, it } from "vitest";

import { brandStyle, contrastRatio, HEX_COLOR, hexToRgb, readableTextOn, relativeLuminance } from "./brand";

describe("hexToRgb", () => {
  it("converte #rrggbb", () => {
    expect(hexToRgb("#8b5e3c")).toEqual({ r: 0x8b, g: 0x5e, b: 0x3c });
  });
});

describe("luminância e contraste (WCAG)", () => {
  it("preto e branco: luminância 0 e 1", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
  });

  it("preto sobre branco dá o máximo, 21:1", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 4);
  });

  it("a ordem dos argumentos não importa", () => {
    expect(contrastRatio("#123456", "#fedcba")).toBeCloseTo(contrastRatio("#fedcba", "#123456"), 10);
  });

  it("cor com ele mesmo dá 1:1", () => {
    expect(contrastRatio("#8b5e3c", "#8b5e3c")).toBeCloseTo(1, 10);
  });
});

describe("readableTextOn", () => {
  it.each([
    ["#ffffff", "#000000"], // fundo claro: texto preto
    ["#ffff00", "#000000"], // amarelo: preto
    ["#000000", "#ffffff"], // fundo escuro: texto branco
    ["#8b5e3c", "#ffffff"], // marrom café: branco
    ["#1d4ed8", "#ffffff"], // azul forte: branco
  ])("sobre %s usa %s", (background, text) => {
    expect(readableTextOn(background)).toBe(text);
  });

  it("o texto escolhido sempre tem contraste de pelo menos 4.5:1 (AA) para qualquer cor de teste", () => {
    for (let r = 0; r < 256; r += 51) {
      for (let g = 0; g < 256; g += 51) {
        for (let b = 0; b < 256; b += 51) {
          const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
          expect(contrastRatio(hex, readableTextOn(hex))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("brandStyle", () => {
  it("sem cor, não há estilo (visual padrão)", () => {
    expect(brandStyle(null)).toBeUndefined();
    expect(brandStyle(undefined)).toBeUndefined();
  });

  it("cor válida vira as duas variáveis, com o texto já escolhido", () => {
    expect(brandStyle("#8b5e3c")).toEqual({ "--brand": "#8b5e3c", "--brand-foreground": "#ffffff" });
  });

  it("valor que não é #rrggbb é ignorado, nunca vira estilo", () => {
    expect(brandStyle("vermelho")).toBeUndefined();
    expect(brandStyle("#abc")).toBeUndefined();
    expect(brandStyle("#8B5E3C")).toBeUndefined(); // a API só devolve minúsculas
  });
});

describe("HEX_COLOR", () => {
  it("aceita só #rrggbb em minúsculas", () => {
    expect(HEX_COLOR.test("#8b5e3c")).toBe(true);
    expect(HEX_COLOR.test("#8B5E3C")).toBe(false);
    expect(HEX_COLOR.test("8b5e3c")).toBe(false);
  });
});
