import { describe, expect, it } from "vitest";

import type { MenuCategory } from "./menu-search";
import { countItems, filterCategories, normalizeText } from "./menu-search";

const item = (id: string, name: string, description: string | null = null) => ({
  id,
  name,
  description,
  price_cents: 100,
  options: [],
  image_url: null,
  available: true,
  featured: false,
});
const cats: MenuCategory[] = [
  { id: "c1", name: "Cafés", items: [item("1", "Espresso"), item("2", "Café com leite", "Leite vaporizado")] },
  { id: "c2", name: "Salgados", items: [item("3", "Pão de queijo", "Mineiro, quentinho"), item("4", "Coxinha")] },
  { id: "c3", name: "Doces", items: [] },
];

describe("normalizeText", () => {
  it.each([
    ["Pão de Queijo", "pao de queijo"],
    ["  café   com   leite ", "cafe com leite"],
    ["AÇÚCAR", "acucar"],
    ["", ""],
  ])("%j -> %j", (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });
});

describe("filterCategories", () => {
  it("busca vazia (ou só espaços) devolve tudo, sem apagar categorias", () => {
    expect(filterCategories(cats, "")).toEqual(cats);
    expect(filterCategories(cats, "   ")).toEqual(cats);
  });

  it("acha pelo nome, ignorando acento e caixa", () => {
    const result = filterCategories(cats, "PAO");
    expect(result.map((c) => c.items.map((i) => i.name))).toEqual([["Pão de queijo"]]);
  });

  it("acha pela descrição", () => {
    const result = filterCategories(cats, "vaporizado");
    expect(result.flatMap((c) => c.items.map((i) => i.name))).toEqual(["Café com leite"]);
  });

  it("remove categorias sem nenhum item que case", () => {
    expect(filterCategories(cats, "espresso").map((c) => c.id)).toEqual(["c1"]);
  });

  it("nada casa: lista vazia", () => {
    expect(filterCategories(cats, "sushi")).toEqual([]);
  });

  it("não altera a lista original", () => {
    const before = JSON.stringify(cats);
    filterCategories(cats, "coxinha");
    expect(JSON.stringify(cats)).toBe(before);
  });
});

describe("countItems", () => {
  it("soma os itens de todas as categorias", () => {
    expect(countItems(cats)).toBe(4);
    expect(countItems([])).toBe(0);
  });
});
