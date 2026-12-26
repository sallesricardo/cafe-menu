import { describe, expect, it } from "vitest";

import { centsToInput, formatCents, MAX_PRICE_CENTS, parsePrice } from "./money";

// O Intl põe um espaço SEM QUEBRA (U+00A0) depois de "R$": normaliza para comparar com texto digitado
const cents = (text: string) => {
  const result = parsePrice(text);
  return result.ok ? result.cents : result.message.replace(/\u00a0/g, " ");
};
const TOO_HIGH = "O preço máximo é R$ 100.000,00";

describe("parsePrice: o que é aceito", () => {
  it.each([
    ["12", 1200],
    ["12,5", 1250],
    ["12,50", 1250],
    ["0,10", 10],
    ["0,05", 5],
    ["0", 0],
    ["0,00", 0],
    ["1,15", 115], // com float, 1.15 * 100 = 114.99999999999999
    ["19,90", 1990],
    ["1.234,56", 123456],
    ["1.234", 123400],
    ["1.500", 150000], // ponto + 3 dígitos = milhar
    ["R$ 12,50", 1250],
    ["r$12,50", 1250],
    ["  12,50  ", 1250],
    ["1 234,56", 123456], // espaço é ignorado
    ["12.5", 1250], // ponto decimal (1 casa)
    ["12.50", 1250], // ponto decimal (2 casas)
    ["007,50", 750],
    ["100.000,00", MAX_PRICE_CENTS],
  ])("%j -> %j", (text, expected) => {
    expect(cents(text)).toBe(expected);
  });

  it("não usa ponto flutuante: centavos 1..99 saem exatos", () => {
    for (let c = 0; c < 100; c++) {
      const text = `3,${String(c).padStart(2, "0")}`;
      expect(parsePrice(text)).toEqual({ ok: true, cents: 300 + c });
    }
  });
});

describe("parsePrice: o que é recusado", () => {
  it.each([
    ["", "Informe o preço"],
    ["   ", "Informe o preço"],
    ["R$", "Informe o preço"],
    ["abc", "Use o formato 12,50"],
    ["12,345", "Use o formato 12,50"], // mais de 2 casas
    ["12.345", 1234500], // não é erro: é milhar (12.345 = R$ 12.345,00)
    ["12,3,4", "Use o formato 12,50"],
    ["-5", "Use o formato 12,50"],
    ["-5,00", "Use o formato 12,50"],
    ["+5", "Use o formato 12,50"],
    ["1e3", "Use o formato 12,50"],
    ["12,", "Use o formato 12,50"],
    [",50", "Use o formato 12,50"],
    ["1..234", "Use o formato 12,50"],
    ["1.23.456", "Use o formato 12,50"], // milhar mal formado
    ["12,50 reais", "Use o formato 12,50"],
    ["12.345.678,90", TOO_HIGH], // formato válido, mas acima do teto
    ["١٢", "Use o formato 12,50"], // dígitos de outro alfabeto
    ["100.000,01", TOO_HIGH],
    ["999999999999", TOO_HIGH],
    ["12345678901234567890", TOO_HIGH],
  ])("%j -> %j", (text, expected) => {
    expect(cents(text)).toBe(expected);
  });
});

describe("formatCents e centsToInput", () => {
  it("formata em reais (o espaço depois de R$ é um espaço sem quebra)", () => {
    const plain = (n: number) => formatCents(n).replace(/\u00a0/g, " ");
    expect(plain(1250)).toBe("R$ 12,50");
    expect(plain(0)).toBe("R$ 0,00");
    expect(plain(5)).toBe("R$ 0,05");
    expect(plain(123456)).toBe("R$ 1.234,56");
    expect(plain(MAX_PRICE_CENTS)).toBe("R$ 100.000,00");
  });

  it.each([
    [1250, "12,50"],
    [0, "0,00"],
    [5, "0,05"],
    [100, "1,00"],
    [123456, "1.234,56".replace(".", "")], // sem milhar: é para editar, e o parser aceita os dois
    [MAX_PRICE_CENTS, "100000,00"],
  ])("centsToInput(%i) = %s", (value, expected) => {
    expect(centsToInput(value)).toBe(expected);
  });

  it("o que o formulário mostra volta para os mesmos centavos (ida e volta)", () => {
    for (const c of [0, 1, 9, 10, 99, 100, 101, 1250, 99999, 123456, MAX_PRICE_CENTS]) {
      expect(parsePrice(centsToInput(c))).toEqual({ ok: true, cents: c });
    }
  });
});
