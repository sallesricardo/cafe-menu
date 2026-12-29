import { describe, expect, it, vi } from "vitest";

import { fetchAllPages, groupByCategory, summarizeOptions } from "./items";

/** Simula a API: `all` itens, páginas por limit/offset. */
const api = <T>(all: T[]) =>
  vi.fn(async (limit: number, offset: number) => ({ data: all.slice(offset, offset + limit), total: all.length }));
const numbers = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("fetchAllPages", () => {
  it("uma página só: um pedido", async () => {
    const getPage = api(numbers(5));
    expect(await fetchAllPages(getPage)).toEqual({ items: numbers(5), total: 5, truncated: false });
    expect(getPage).toHaveBeenCalledTimes(1);
    expect(getPage).toHaveBeenCalledWith(100, 0);
  });

  it("várias páginas: pede com o offset certo e junta tudo, sem repetir nem perder", async () => {
    const getPage = api(numbers(250));
    const result = await fetchAllPages(getPage);

    expect(result.items).toEqual(numbers(250));
    expect(result.truncated).toBe(false);
    expect(getPage.mock.calls).toEqual([
      [100, 0],
      [100, 100],
      [100, 200],
    ]);
  });

  it("tamanho exato de página não pede uma página a mais", async () => {
    const getPage = api(numbers(100));
    await fetchAllPages(getPage);
    expect(getPage).toHaveBeenCalledTimes(1);
  });

  it("lista vazia", async () => {
    expect(await fetchAllPages(api([]))).toEqual({ items: [], total: 0, truncated: false });
  });

  it("para na trava de páginas e avisa que ficou incompleto", async () => {
    const getPage = api(numbers(500));
    const result = await fetchAllPages(getPage, { pageSize: 100, maxPages: 3 });

    expect(result.items).toHaveLength(300);
    expect(result).toMatchObject({ total: 500, truncated: true });
    expect(getPage).toHaveBeenCalledTimes(3);
  });

  it("página vazia com total maior (itens apagados no meio) não vira laço infinito", async () => {
    const getPage = vi.fn(async (_limit: number, offset: number) =>
      offset === 0 ? { data: [1, 2, 3], total: 10 } : { data: [], total: 10 },
    );
    const result = await fetchAllPages(getPage, { pageSize: 3 });

    expect(getPage).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ items: [1, 2, 3], truncated: true });
  });

  it("erro da API em qualquer página é repassado", async () => {
    const getPage = vi
      .fn()
      .mockResolvedValueOnce({ data: numbers(100), total: 300 })
      .mockRejectedValueOnce(new Error("falhou"));
    await expect(fetchAllPages(getPage)).rejects.toThrow("falhou");
  });
});

describe("groupByCategory", () => {
  const categories = [
    { id: "c1", name: "Cafés" },
    { id: "c2", name: "Doces" },
    { id: "c3", name: "Salgados" },
  ];
  const items = [
    { id: "i1", category_id: "c1" },
    { id: "i2", category_id: "c1" },
    { id: "i3", category_id: "c3" },
  ];

  it("agrupa na ordem das categorias, mantendo a ordem dos itens, e inclui categorias vazias", () => {
    const groups = groupByCategory(categories, items);
    expect(groups.map((g) => [g.category.id, g.items.map((i) => i.id)])).toEqual([
      ["c1", ["i1", "i2"]],
      ["c2", []],
      ["c3", ["i3"]],
    ]);
  });

  it("sem categorias não há grupos", () => {
    expect(groupByCategory([], items)).toEqual([]);
  });
});

describe("opções", () => {
  const opt = (kind: string, name: string) => ({ kind, name });

  it.each([
    [[], "Sem opções"],
    [[opt("size", "P")], "1 tamanho"],
    [[opt("size", "P"), opt("size", "G")], "2 tamanhos"],
    [[opt("addon", "Leite")], "1 adicional"],
    [[opt("addon", "A"), opt("addon", "B"), opt("addon", "C")], "3 adicionais"],
    [[opt("size", "P"), opt("addon", "A"), opt("size", "G"), opt("addon", "B")], "2 tamanhos, 2 adicionais"],
  ])("resumo de %j", (options, expected) => {
    expect(summarizeOptions(options)).toBe(expected);
  });
});
