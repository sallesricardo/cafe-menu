// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { deferred, fail, ok, router } from "@/test/helpers";

const client = vi.hoisted(() => ({ POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: client }));

import type { Item } from "@/lib/items";

import { ItemForm } from "./item-form";

const SLUG = "cafe-central";
const CATEGORIES = [
  { id: "c1", name: "Cafés" },
  { id: "c2", name: "Doces" },
];
const ITEM: Item = {
  id: "i1",
  category_id: "c1",
  name: "Latte",
  description: "Com leite",
  price_cents: 1000,
  position: 0,
  options: [],
  image_url: null,
  available: true,
  featured: false,
};
const LIST = `/painel/${SLUG}/itens`;

beforeEach(() => vi.clearAllMocks());

function create(props: { defaultCategoryId?: string } = {}) {
  render(<ItemForm slug={SLUG} categories={CATEGORIES} {...props} />);
  return userEvent.setup();
}
function edit(item: Item = ITEM) {
  render(<ItemForm slug={SLUG} categories={CATEGORIES} item={item} />);
  return userEvent.setup();
}
const submit = (user: ReturnType<typeof userEvent.setup>, label: string) =>
  user.click(screen.getByRole("button", { name: label }));
const type = async (user: ReturnType<typeof userEvent.setup>, label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await user.clear(field);
  if (value) await user.type(field, value);
};

describe("criar", () => {
  it("lista as categorias e começa sem nenhuma escolhida", () => {
    create();
    const select = screen.getByLabelText("Categoria");
    expect(select).toHaveValue("");
    expect(screen.getByRole("option", { name: "Escolha a categoria" })).toBeDisabled();
    expect(screen.getByRole("option", { name: "Doces" })).toBeInTheDocument();
  });

  it("pré-seleciona a categoria vinda do link 'Novo item aqui'", () => {
    create({ defaultCategoryId: "c2" });
    expect(screen.getByLabelText("Categoria")).toHaveValue("c2");
  });

  it("cria o item (preço em reais vira centavos) e vai para a edição, onde se cadastram as opções", async () => {
    client.POST.mockResolvedValue(ok({ ...ITEM, id: "i9", name: "Espresso" }, 201));
    const user = create();

    await user.selectOptions(screen.getByLabelText("Categoria"), "c1");
    await type(user, "Nome", "  Espresso  ");
    await type(user, "Preço (R$)", "9,50");
    await type(user, "Descrição (opcional)", "Curto e forte");
    await submit(user, "Criar item");

    expect(client.POST).toHaveBeenCalledWith("/admin/{slug}/items", {
      params: { path: { slug: SLUG } },
      body: {
        category_id: "c1",
        name: "Espresso",
        description: "Curto e forte",
        price_cents: 950,
        available: true,
        featured: false,
      },
    });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`${LIST}/i9`));
  });

  it.each([
    ["12", 1200],
    ["12,5", 1250],
    ["R$ 1.234,56", 123456],
    ["0", 0],
    ["19.90", 1990],
  ])("preço %j vai para a API como %i centavos", async (typed, cents) => {
    client.POST.mockResolvedValue(ok({ ...ITEM, id: "i9" }, 201));
    const user = create({ defaultCategoryId: "c1" });

    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", typed);
    await submit(user, "Criar item");

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    expect(client.POST.mock.calls[0][1].body.price_cents).toBe(cents);
  });

  it("descrição em branco vai como nulo", async () => {
    client.POST.mockResolvedValue(ok({ ...ITEM, id: "i9" }, 201));
    const user = create({ defaultCategoryId: "c1" });

    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", "5");
    await type(user, "Descrição (opcional)", "   ");
    await submit(user, "Criar item");

    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    expect(client.POST.mock.calls[0][1].body.description).toBeNull();
  });

  it("dados inválidos aparecem junto de cada campo e NADA vai para a API", async () => {
    const user = create();

    await type(user, "Preço (R$)", "12,345");
    await submit(user, "Criar item");

    expect(screen.getByText("Informe o nome")).toBeInTheDocument();
    expect(screen.getByText("Use o formato 12,50")).toBeInTheDocument();
    // a opção desabilitada do seletor tem o mesmo texto: a mensagem de erro é o parágrafo
    expect(screen.getByText("Escolha a categoria", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByLabelText("Preço (R$)")).toHaveAttribute("aria-invalid", "true");
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("nome em branco, com o resto válido, não chama a API", async () => {
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "   ");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    expect(screen.getByText("Informe o nome")).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("sem categoria escolhida, com o resto válido, não chama a API", async () => {
    const user = create();
    await type(user, "Nome", "Espresso");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    expect(screen.getByText("Escolha a categoria", { selector: "p" })).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("preço em branco, com o resto válido, não chama a API", async () => {
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "Espresso");
    await submit(user, "Criar item");

    expect(screen.getByText("Informe o preço")).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("preço acima do teto é recusado antes de chamar a API", async () => {
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", "100.000,01");
    await submit(user, "Criar item");

    expect(await screen.findByText(/O preço máximo é/)).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("nome repetido na categoria aparece no campo do nome", async () => {
    client.POST.mockResolvedValue(
      fail(409, { code: "item_name_taken", message: "Já existe um item com esse nome nesta categoria" }),
    );
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "Latte");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    const name = screen.getByLabelText("Nome");
    expect(await screen.findByText("Já existe um item com esse nome nesta categoria")).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveValue("Latte");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("categoria que não existe mais aparece no campo da categoria", async () => {
    client.POST.mockResolvedValue(fail(404, { code: "category_not_found", message: "Categoria não encontrada" }));
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    expect(await screen.findByText("Categoria não encontrada")).toBeInTheDocument();
    expect(screen.getByLabelText("Categoria")).toHaveAttribute("aria-invalid", "true");
  });

  it("erros de validação da API vão para os campos certos, em português (price_cents vira o campo do preço)", async () => {
    client.POST.mockResolvedValue(
      fail(422, {
        code: "validation_error",
        message: "Dados inválidos",
        fields: [
          {
            field: "body.price_cents",
            code: "less_than_equal",
            message: "Input should be less than or equal to 10000000",
          },
          { field: "body.name", code: "string_too_long", message: "String should have at most 80 characters" },
        ],
      }),
    );
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    expect(await screen.findByText("Informe um preço válido, por exemplo 12,50")).toBeInTheDocument();
    expect(screen.getByText("Texto longo demais")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("erro de servidor vira alerta com o código de suporte, e o que foi digitado permanece", async () => {
    client.POST.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "Espresso");
    await type(user, "Preço (R$)", "9,50");
    await submit(user, "Criar item");

    expect(await screen.findByRole("alert")).toHaveTextContent("Código para o suporte: req-teste-0001");
    expect(screen.getByLabelText("Nome")).toHaveValue("Espresso");
    expect(screen.getByRole("button", { name: "Criar item" })).toBeEnabled();
  });

  it("sessão expirada (401) leva ao login com o aviso", async () => {
    client.POST.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?expired=1"));
  });

  it("enquanto envia, bloqueia os campos e não envia duas vezes", async () => {
    const pending = deferred<ReturnType<typeof ok>>();
    client.POST.mockReturnValue(pending.promise);
    const user = create({ defaultCategoryId: "c1" });
    await type(user, "Nome", "X");
    await type(user, "Preço (R$)", "10");
    await submit(user, "Criar item");

    expect(screen.getByRole("button", { name: "Salvando…" })).toBeDisabled();
    expect(screen.getByLabelText("Nome")).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Nome").closest("form")!); // Enter no campo também envia
    expect(client.POST).toHaveBeenCalledTimes(1);

    pending.resolve(ok({ ...ITEM, id: "i9" }, 201));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
  });

  it("não mostra o botão de excluir ao criar", () => {
    create();
    expect(screen.queryByRole("button", { name: /Excluir item/ })).not.toBeInTheDocument();
  });
});

describe("editar", () => {
  it("vem preenchido com os dados do item (preço em reais)", () => {
    edit();
    expect(screen.getByLabelText("Nome")).toHaveValue("Latte");
    expect(screen.getByLabelText("Preço (R$)")).toHaveValue("10,00");
    expect(screen.getByLabelText("Descrição (opcional)")).toHaveValue("Com leite");
    expect(screen.getByLabelText("Categoria")).toHaveValue("c1");
  });

  it("sem alterações não chama a API", async () => {
    const user = edit();
    await submit(user, "Salvar alterações");

    expect(await screen.findByText("Nenhuma alteração para salvar.")).toBeInTheDocument();
    expect(client.PATCH).not.toHaveBeenCalled();
  });

  it("envia só o que mudou", async () => {
    client.PATCH.mockResolvedValue(ok({ ...ITEM, price_cents: 1250 }));
    const user = edit();

    await type(user, "Preço (R$)", "12,50");
    await submit(user, "Salvar alterações");

    expect(client.PATCH).toHaveBeenCalledWith("/admin/{slug}/items/{item_id}", {
      params: { path: { slug: SLUG, item_id: "i1" } },
      body: { price_cents: 1250 },
    });
    expect(await screen.findByText("Alterações salvas.")).toBeInTheDocument();
  });

  it("depois de salvar, a próxima comparação é com o valor salvo (salvar de novo não repete o pedido)", async () => {
    client.PATCH.mockResolvedValue(ok({ ...ITEM, name: "Latte grande" }));
    const user = edit();

    await type(user, "Nome", "Latte grande");
    await submit(user, "Salvar alterações");
    await screen.findByText("Alterações salvas.");
    await submit(user, "Salvar alterações");

    expect(await screen.findByText("Nenhuma alteração para salvar.")).toBeInTheDocument();
    expect(client.PATCH).toHaveBeenCalledTimes(1);
  });

  it("apagar a descrição envia nulo; trocar a categoria envia o id novo", async () => {
    client.PATCH.mockResolvedValue(ok({ ...ITEM, description: null, category_id: "c2" }));
    const user = edit();

    await type(user, "Descrição (opcional)", "");
    await user.selectOptions(screen.getByLabelText("Categoria"), "c2");
    await submit(user, "Salvar alterações");

    expect(client.PATCH.mock.calls[0][1].body).toEqual({ description: null, category_id: "c2" });
    await waitFor(() => expect(screen.getByLabelText("Descrição (opcional)")).toHaveValue(""));
  });

  it("nome repetido: mostra o erro no campo e não diz que salvou", async () => {
    client.PATCH.mockResolvedValue(
      fail(409, { code: "item_name_taken", message: "Já existe um item com esse nome nesta categoria" }),
    );
    const user = edit();
    await type(user, "Nome", "Espresso");
    await submit(user, "Salvar alterações");

    expect(await screen.findByText("Já existe um item com esse nome nesta categoria")).toBeInTheDocument();
    expect(screen.queryByText("Alterações salvas.")).not.toBeInTheDocument();
  });

  it("apagar o nome na edição também não chama a API", async () => {
    const user = edit();
    await type(user, "Nome", "");
    await submit(user, "Salvar alterações");

    expect(await screen.findByText("Informe o nome")).toBeInTheDocument();
    expect(client.PATCH).not.toHaveBeenCalled();
  });

  it("Voltar leva à lista de itens", async () => {
    const user = edit();
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(router.push).toHaveBeenCalledWith(LIST);
  });
});

describe("excluir", () => {
  it("pede confirmação, exclui e volta para a lista", async () => {
    client.DELETE.mockResolvedValue(ok(undefined, 204));
    const user = edit();

    await user.click(screen.getByRole("button", { name: "Excluir item" }));
    expect(screen.getByText("Excluir “Latte” e as opções dele?")).toBeInTheDocument();
    expect(client.DELETE).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirmar exclusão" }));

    expect(client.DELETE).toHaveBeenCalledWith("/admin/{slug}/items/{item_id}", {
      params: { path: { slug: SLUG, item_id: "i1" } },
    });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(LIST));
  });

  it("cancelar não exclui nada", async () => {
    const user = edit();
    await user.click(screen.getByRole("button", { name: "Excluir item" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(client.DELETE).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Excluir item" })).toBeInTheDocument();
  });

  it("item que já foi excluído em outro lugar (404): o objetivo foi atingido, volta para a lista", async () => {
    client.DELETE.mockResolvedValue(fail(404, { code: "item_not_found", message: "Item não encontrado" }));
    const user = edit();
    await user.click(screen.getByRole("button", { name: "Excluir item" }));
    await user.click(screen.getByRole("button", { name: "Confirmar exclusão" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith(LIST));
  });

  it("falha ao excluir: mostra o erro, fica na página e volta ao botão normal", async () => {
    client.DELETE.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    const user = edit();
    await user.click(screen.getByRole("button", { name: "Excluir item" }));
    await user.click(screen.getByRole("button", { name: "Confirmar exclusão" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Erro interno do servidor");
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Excluir item" })).toBeEnabled();
  });

  it("envia disponibilidade e destaque ao criar, e só o que mudou ao editar", async () => {
    client.POST.mockResolvedValue(ok({ ...ITEM, id: "i9" }, 201));
    const created = create({ defaultCategoryId: "c1" });
    await type(created, "Nome", "X");
    await type(created, "Preço (R$)", "10");
    await created.click(screen.getByLabelText("Destaque"));
    await submit(created, "Criar item");
    await waitFor(() => expect(client.POST).toHaveBeenCalled());
    expect(client.POST.mock.calls[0][1].body).toMatchObject({ available: true, featured: true });
  });

  it("marcar 'Disponível' como desmarcado vai como available: false na alteração", async () => {
    client.PATCH.mockResolvedValue(ok({ ...ITEM, available: false }));
    const user = edit();
    await user.click(screen.getByLabelText("Disponível"));
    await submit(user, "Salvar alterações");
    await waitFor(() => expect(client.PATCH).toHaveBeenCalled());
    expect(client.PATCH.mock.calls[0][1].body).toEqual({ available: false });
  });
});
