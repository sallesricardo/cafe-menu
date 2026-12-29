// @vitest-environment jsdom
// O arrastar de verdade (ponteiro e teclado do dnd-kit) precisa de layout real e não funciona no jsdom.
// Aqui se testa a LIGAÇÃO: o que o gerenciador faz quando o dnd-kit avisa que um item foi solto.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { ok, router } from "@/test/helpers";

const client = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }));
const dnd = vi.hoisted(() => ({ props: null as null | { onDragEnd: (e: unknown) => void } }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: client }));
vi.mock("@dnd-kit/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dnd-kit/core")>()),
  DndContext: (props: { onDragEnd: (e: unknown) => void; children: React.ReactNode }) => {
    dnd.props = props;
    return <div>{props.children}</div>;
  },
}));

import { CategoryManager } from "./category-manager";

const cat = (id: string, name: string, position: number) => ({ id, name, position });
const INITIAL = [cat("c1", "Cafés", 0), cat("c2", "Doces", 1), cat("c3", "Salgados", 2)];
const names = () =>
  within(screen.getByRole("list", { name: "Categorias" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent?.trim());
// async: o salvamento entra em uma fila de promessas, que só anda quando o act espera as microtarefas
const drop = (activeId: string, overId: string | null) =>
  act(async () => dnd.props!.onDragEnd({ active: { id: activeId }, over: overId ? { id: overId } : null }));

beforeEach(() => {
  vi.clearAllMocks();
  client.PUT.mockResolvedValue(ok());
  render(<CategoryManager slug="cafe-central" initial={INITIAL} canManage />);
});

describe("soltar um item (onDragEnd do dnd-kit)", () => {
  it("reordena e salva com todos os ids na nova ordem", async () => {
    await drop("c1", "c3");

    expect(names()).toEqual(["Doces", "Salgados", "Cafés"]);
    expect(client.PUT).toHaveBeenCalledWith("/admin/{slug}/categories/order", {
      params: { path: { slug: "cafe-central" } },
      body: { ids: ["c2", "c3", "c1"] },
    });
    await waitFor(() => expect(screen.queryByText("Salvando a ordem…")).not.toBeInTheDocument());
  });

  it.each([
    ["no mesmo item", "c2", "c2"],
    ["fora da lista", "c2", null],
  ])("soltar %s não faz nada", async (_nome, active, over) => {
    await drop(active, over);

    expect(names()).toEqual(["Cafés", "Doces", "Salgados"]);
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it("anuncia a nova posição para leitores de tela", async () => {
    await drop("c3", "c1");
    expect(screen.getByRole("status")).toHaveTextContent("Salgados movida para a posição 1 de 3.");
  });
});
