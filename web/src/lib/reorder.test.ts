import { describe, expect, it } from "vitest";

import { applyDragEnd, moveItem } from "./reorder";

const list = ["a", "b", "c", "d"];
const items = list.map((id) => ({ id }));
const ids = (xs: { id: string }[] | null) => xs?.map((x) => x.id);

describe("moveItem", () => {
  it.each([
    [0, 2, ["b", "c", "a", "d"]],
    [3, 0, ["d", "a", "b", "c"]],
    [1, 2, ["a", "c", "b", "d"]],
    [2, 1, ["a", "c", "b", "d"]],
  ])("move do índice %i para %i", (from, to, expected) => {
    expect(moveItem(list, from, to)).toEqual(expected);
  });

  it("não altera a lista original", () => {
    const original = [...list];
    moveItem(list, 0, 3);
    expect(list).toEqual(original);
  });

  it.each([
    ["mesmo lugar", 1, 1],
    ["origem negativa", -1, 2],
    ["destino negativo", 1, -1],
    ["origem fora da lista", 9, 0],
    ["destino fora da lista", 0, 9],
  ])("%s: devolve uma cópia igual", (_nome, from, to) => {
    const result = moveItem(list, from, to);
    expect(result).toEqual(list);
    expect(result).not.toBe(list);
  });

  it("lista vazia e de um item", () => {
    expect(moveItem([], 0, 1)).toEqual([]);
    expect(moveItem(["x"], 0, 0)).toEqual(["x"]);
  });
});

describe("applyDragEnd", () => {
  it("arrastar para baixo põe o item na posição do alvo", () => {
    expect(ids(applyDragEnd(items, "a", "c"))).toEqual(["b", "c", "a", "d"]);
  });

  it("arrastar para cima também", () => {
    expect(ids(applyDragEnd(items, "d", "b"))).toEqual(["a", "d", "b", "c"]);
  });

  it.each([
    ["soltou no mesmo item", "b", "b"],
    ["soltou fora da lista (sem alvo)", "b", null],
    ["alvo indefinido", "b", undefined],
    ["item de origem desconhecido", "zz", "a"],
    ["alvo desconhecido", "a", "zz"],
  ])("%s: nada muda (null)", (_nome, active, over) => {
    expect(applyDragEnd(items, active, over)).toBeNull();
  });
});
