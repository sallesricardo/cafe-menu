// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { deferred, fail, ok, router } from "@/test/helpers";

const client = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: client }));

import { CategoryManager } from "./category-manager";

const SLUG = "cafe-central";
const cat = (id: string, name: string, position: number) => ({ id, name, position });
const INITIAL = [cat("c1", "Cafés", 0), cat("c2", "Doces", 1), cat("c3", "Salgados", 2)];

function setup(props: Partial<{ canManage: boolean; initial: typeof INITIAL }> = {}) {
  const user = userEvent.setup();
  render(<CategoryManager slug={SLUG} initial={props.initial ?? INITIAL} canManage={props.canManage ?? true} />);
  return user;
}

/** Nomes na ordem em que aparecem na tela. */
const names = () =>
  within(screen.getByRole("list", { name: "Categorias" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent?.trim());
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => vi.clearAllMocks());

describe("somente leitura (equipe)", () => {
  it("mostra a lista e o aviso, sem nenhum controle de edição", () => {
    setup({ canManage: false });

    expect(names()).toEqual(["Cafés", "Doces", "Salgados"]);
    expect(screen.getByText(/somente leitura/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument(); // sem alça, setas, renomear, excluir nem adicionar
    expect(screen.queryByLabelText("Nova categoria")).not.toBeInTheDocument();
  });

  it("estado vazio tem texto diferente para quem gerencia e para quem só lê", () => {
    const { unmount } = render(<CategoryManager slug={SLUG} initial={[]} canManage={false} />);
    expect(screen.getByText("Nenhuma categoria cadastrada.")).toBeInTheDocument();
    unmount();
    render(<CategoryManager slug={SLUG} initial={[]} canManage />);
    expect(screen.getByText("Nenhuma categoria ainda. Crie a primeira abaixo.")).toBeInTheDocument();
  });
});

describe("criar", () => {
  it("adiciona no fim da lista e limpa o campo", async () => {
    client.POST.mockResolvedValue(ok(cat("c4", "Bebidas", 3), 201));
    const user = setup();

    await user.type(screen.getByLabelText("Nova categoria"), "  Bebidas  ");
    await user.click(button("Adicionar"));

    expect(client.POST).toHaveBeenCalledWith("/admin/{slug}/categories", {
      params: { path: { slug: SLUG } },
      body: { name: "Bebidas" },
    });
    await waitFor(() => expect(names()).toEqual(["Cafés", "Doces", "Salgados", "Bebidas"]));
    expect(screen.getByLabelText("Nova categoria")).toHaveValue("");
  });

  it("nome em branco não chama a API", async () => {
    const user = setup();
    await user.type(screen.getByLabelText("Nova categoria"), "   ");
    await user.click(button("Adicionar"));

    expect(await screen.findByText("Informe um nome")).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("nome repetido aparece junto do campo e nada é adicionado", async () => {
    client.POST.mockResolvedValue(
      fail(409, { code: "category_name_taken", message: "Já existe uma categoria com esse nome" }),
    );
    const user = setup();

    await user.type(screen.getByLabelText("Nova categoria"), "doces");
    await user.click(button("Adicionar"));

    const input = screen.getByLabelText("Nova categoria");
    expect(await screen.findByText("Já existe uma categoria com esse nome")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Já existe uma categoria com esse nome");
    expect(names()).toEqual(["Cafés", "Doces", "Salgados"]);
    expect(input).toHaveValue("doces"); // o que a pessoa digitou continua lá
  });

  it("erro de validação da API vem em português, no campo", async () => {
    client.POST.mockResolvedValue(
      fail(422, {
        code: "validation_error",
        message: "Dados inválidos",
        fields: [{ field: "body.name", code: "string_too_long", message: "String should have at most 60 characters" }],
      }),
    );
    const user = setup();
    await user.type(screen.getByLabelText("Nova categoria"), "x");
    await user.click(button("Adicionar"));

    expect(await screen.findByText("Texto longo demais")).toBeInTheDocument();
  });

  it("erro de servidor vira alerta geral com o código de suporte", async () => {
    client.POST.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    const user = setup();
    await user.type(screen.getByLabelText("Nova categoria"), "x");
    await user.click(button("Adicionar"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Código para o suporte: req-teste-0001");
    expect(names()).toEqual(["Cafés", "Doces", "Salgados"]);
  });

  it("sessão expirada (401) leva ao login com o aviso", async () => {
    client.POST.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    const user = setup();
    await user.type(screen.getByLabelText("Nova categoria"), "x");
    await user.click(button("Adicionar"));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?expired=1"));
  });
});

describe("renomear", () => {
  const rename = (id: string) => ({ params: { path: { slug: SLUG, category_id: id } } });

  it("edita o nome e atualiza a linha", async () => {
    client.PATCH.mockResolvedValue(ok(cat("c2", "Sobremesas", 1)));
    const user = setup();

    await user.click(button("Renomear Doces"));
    const input = screen.getByLabelText("Novo nome para Doces");
    expect(input).toHaveValue("Doces");
    await user.clear(input);
    await user.type(input, "Sobremesas");
    await user.click(button("Salvar nome de Doces"));

    expect(client.PATCH).toHaveBeenCalledWith("/admin/{slug}/categories/{category_id}", {
      ...rename("c2"),
      body: { name: "Sobremesas" },
    });
    await waitFor(() => expect(names()).toEqual(["Cafés", "Sobremesas", "Salgados"]));
  });

  it("Enter salva e Escape cancela sem chamar a API", async () => {
    client.PATCH.mockResolvedValue(ok(cat("c1", "Cafés quentes", 0)));
    const user = setup();

    await user.click(button("Renomear Cafés"));
    await user.type(screen.getByLabelText("Novo nome para Cafés"), "{Escape}");
    expect(client.PATCH).not.toHaveBeenCalled();
    expect(names()[0]).toBe("Cafés");

    await user.click(button("Renomear Cafés"));
    await user.type(screen.getByLabelText("Novo nome para Cafés"), " quentes{Enter}");
    await waitFor(() =>
      expect(client.PATCH).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ body: { name: "Cafés quentes" } }),
      ),
    );
  });

  it("nome igual ao atual só fecha a edição, sem chamar a API", async () => {
    const user = setup();
    await user.click(button("Renomear Cafés"));
    await user.click(button("Salvar nome de Cafés"));

    expect(client.PATCH).not.toHaveBeenCalled();
    expect(button("Renomear Cafés")).toBeInTheDocument();
  });

  it("nome em branco: avisa e continua editando", async () => {
    const user = setup();
    await user.click(button("Renomear Cafés"));
    await user.clear(screen.getByLabelText("Novo nome para Cafés"));
    await user.click(button("Salvar nome de Cafés"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Informe um nome");
    expect(client.PATCH).not.toHaveBeenCalled();
  });

  it("nome repetido: mostra o erro na linha e mantém a edição aberta", async () => {
    client.PATCH.mockResolvedValue(
      fail(409, { code: "category_name_taken", message: "Já existe uma categoria com esse nome" }),
    );
    const user = setup();

    await user.click(button("Renomear Doces"));
    const input = screen.getByLabelText("Novo nome para Doces");
    await user.clear(input);
    await user.type(input, "Cafés");
    await user.click(button("Salvar nome de Doces"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Já existe uma categoria com esse nome");
    expect(screen.getByLabelText("Novo nome para Doces")).toHaveValue("Cafés");
  });

  it("categoria que já não existe (404) some da lista com um aviso", async () => {
    client.PATCH.mockResolvedValue(fail(404, { code: "category_not_found", message: "Categoria não encontrada" }));
    const user = setup();

    await user.click(button("Renomear Doces"));
    await user.type(screen.getByLabelText("Novo nome para Doces"), "x");
    await user.click(button("Salvar nome de Doces"));

    await waitFor(() => expect(names()).toEqual(["Cafés", "Salgados"]));
    expect(screen.getByText(/já não existe/)).toBeInTheDocument();
  });
});

describe("excluir", () => {
  it("pede confirmação e só então chama a API", async () => {
    client.DELETE.mockResolvedValue(ok(undefined, 204));
    const user = setup();

    await user.click(button("Excluir Doces"));
    expect(screen.getByText("Excluir “Doces”?")).toBeInTheDocument();
    expect(client.DELETE).not.toHaveBeenCalled();
    await user.click(button("Confirmar exclusão"));

    expect(client.DELETE).toHaveBeenCalledWith("/admin/{slug}/categories/{category_id}", {
      params: { path: { slug: SLUG, category_id: "c2" } },
    });
    await waitFor(() => expect(names()).toEqual(["Cafés", "Salgados"]));
  });

  it("cancelar não exclui nada", async () => {
    const user = setup();
    await user.click(button("Excluir Doces"));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(client.DELETE).not.toHaveBeenCalled();
    expect(names()).toEqual(["Cafés", "Doces", "Salgados"]);
  });

  it("categoria com itens (409): explica o motivo e mantém a linha", async () => {
    client.DELETE.mockResolvedValue(
      fail(409, { code: "category_not_empty", message: "A categoria ainda tem itens: mova ou exclua os itens antes" }),
    );
    const user = setup();

    await user.click(button("Excluir Doces"));
    await user.click(button("Confirmar exclusão"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A categoria ainda tem itens: mova ou exclua os itens antes",
    );
    expect(names()[1]).toMatch(/^Doces/); // a linha continua lá (com a mensagem embaixo)
    expect(button("Excluir Doces")).toBeInTheDocument(); // voltou ao modo normal
  });

  it("categoria que já foi excluída em outro lugar (404) some com um aviso", async () => {
    client.DELETE.mockResolvedValue(fail(404, { code: "category_not_found", message: "Categoria não encontrada" }));
    const user = setup();

    await user.click(button("Excluir Doces"));
    await user.click(button("Confirmar exclusão"));

    await waitFor(() => expect(names()).toEqual(["Cafés", "Salgados"]));
    expect(screen.getByText(/já não existe/)).toBeInTheDocument();
  });
});

describe("reordenar pelos botões", () => {
  const order = (...ids: string[]) => ({ params: { path: { slug: SLUG } }, body: { ids } });

  it("a primeira não sobe e a última não desce", () => {
    setup();
    expect(button("Mover Cafés para cima")).toBeDisabled();
    expect(button("Mover Salgados para baixo")).toBeDisabled();
    expect(button("Mover Doces para cima")).toBeEnabled();
    expect(button("Mover Doces para baixo")).toBeEnabled();
  });

  it("a tela muda na hora, a API recebe todos os ids na nova ordem e o leitor de tela é avisado", async () => {
    const pending = deferred<ReturnType<typeof ok>>();
    client.PUT.mockReturnValue(pending.promise);
    const user = setup();

    await user.click(button("Mover Doces para cima"));

    expect(names()).toEqual(["Doces", "Cafés", "Salgados"]); // antes de a API responder
    expect(client.PUT).toHaveBeenCalledWith("/admin/{slug}/categories/order", order("c2", "c1", "c3"));
    // o dnd-kit tem a própria região "status" (anúncios de arrastar): procura a nossa pelo texto
    expect(screen.getAllByRole("status").map((el) => el.textContent)).toContain("Doces movida para a posição 1 de 3.");
    expect(screen.getByText("Salvando a ordem…")).toBeInTheDocument();

    pending.resolve(ok());
    await waitFor(() => expect(screen.queryByText("Salvando a ordem…")).not.toBeInTheDocument());
    expect(names()).toEqual(["Doces", "Cafés", "Salgados"]);
  });

  it("enquanto salva a ordem, criar, renomear e excluir esperam", async () => {
    client.PUT.mockReturnValue(deferred<ReturnType<typeof ok>>().promise);
    const user = setup();

    await user.click(button("Mover Doces para cima"));

    expect(button("Adicionar")).toBeDisabled();
    expect(button("Renomear Cafés")).toBeDisabled();
    expect(button("Excluir Cafés")).toBeDisabled();
  });

  it("movimentos rápidos são enviados em fila, cada um na ordem em que foi feito", async () => {
    const first = deferred<ReturnType<typeof ok>>();
    const second = deferred<ReturnType<typeof ok>>();
    client.PUT.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const user = setup();

    await user.click(button("Mover Doces para cima")); // Doces, Cafés, Salgados
    await user.click(button("Mover Salgados para cima")); // Doces, Salgados, Cafés
    expect(names()).toEqual(["Doces", "Salgados", "Cafés"]);
    expect(client.PUT).toHaveBeenCalledTimes(1); // a segunda espera a primeira terminar

    first.resolve(ok());
    await waitFor(() => expect(client.PUT).toHaveBeenCalledTimes(2));
    expect(client.PUT).toHaveBeenNthCalledWith(1, "/admin/{slug}/categories/order", order("c2", "c1", "c3"));
    expect(client.PUT).toHaveBeenNthCalledWith(2, "/admin/{slug}/categories/order", order("c2", "c3", "c1"));

    second.resolve(ok());
    await waitFor(() => expect(screen.queryByText("Salvando a ordem…")).not.toBeInTheDocument());
    expect(client.GET).not.toHaveBeenCalled(); // sem falha, sem recarregar
  });

  it("se a API falhar, a lista volta ao que o servidor tem e o erro aparece", async () => {
    client.PUT.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    client.GET.mockResolvedValue(ok(INITIAL));
    const user = setup();

    await user.click(button("Mover Doces para cima"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Erro interno do servidor");
    await waitFor(() => expect(names()).toEqual(["Cafés", "Doces", "Salgados"]));
    expect(client.GET).toHaveBeenCalledWith("/admin/{slug}/categories", { params: { path: { slug: SLUG } } });
  });

  it("se a primeira da fila falhar, as seguintes não são enviadas e a tela é recarregada uma vez", async () => {
    const first = deferred<ReturnType<typeof fail>>();
    client.PUT.mockReturnValueOnce(first.promise);
    client.GET.mockResolvedValue(ok(INITIAL));
    const user = setup();

    await user.click(button("Mover Doces para cima"));
    await user.click(button("Mover Salgados para cima"));
    first.resolve(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));

    await waitFor(() => expect(names()).toEqual(["Cafés", "Doces", "Salgados"]));
    expect(client.PUT).toHaveBeenCalledTimes(1); // a segunda partia de uma ordem que não foi salva
    expect(client.GET).toHaveBeenCalledTimes(1);
  });

  it("lista alterada em outro lugar (422 invalid_order): recarrega e explica", async () => {
    client.PUT.mockResolvedValue(
      fail(422, { code: "invalid_order", message: "A lista deve conter exatamente todas as categorias" }),
    );
    client.GET.mockResolvedValue(ok([...INITIAL, cat("c9", "Bebidas", 3)]));
    const user = setup();

    await user.click(button("Mover Doces para cima"));

    expect(await screen.findByText(/alterada em outro lugar/)).toBeInTheDocument();
    await waitFor(() => expect(names()).toEqual(["Cafés", "Doces", "Salgados", "Bebidas"]));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // é aviso, não erro
  });

  it("sessão expirada ao salvar a ordem leva ao login", async () => {
    client.PUT.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    client.GET.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    const user = setup();

    await user.click(button("Mover Doces para cima"));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?expired=1"));
  });
});
