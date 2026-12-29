// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { fail, ok, router } from "@/test/helpers";

const client = vi.hoisted(() => ({ POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: client }));

import { MAX_OPTIONS_PER_ITEM, type Option } from "@/lib/items";

import { OptionsManager } from "./options-manager";

const SLUG = "cafe-central";
const ITEM_ID = "i1";
const opt = (id: string, kind: string, name: string, price_cents: number, position = 0): Option => ({
  id,
  kind,
  name,
  price_cents,
  position,
});
const INITIAL = [
  opt("o1", "size", "Pequeno", 0, 0),
  opt("o2", "size", "Grande", 400, 1),
  opt("o3", "addon", "Chantilly", 200, 0),
];
const path = { slug: SLUG, item_id: ITEM_ID };

function setup(props: Partial<{ initial: Option[]; canManage: boolean }> = {}) {
  render(
    <OptionsManager
      slug={SLUG}
      itemId={ITEM_ID}
      initial={props.initial ?? INITIAL}
      canManage={props.canManage ?? true}
    />,
  );
  return userEvent.setup();
}
const group = (title: string) => within(screen.getByRole("region", { name: title }));
const rowsOf = (title: string) =>
  group(title)
    .getAllByRole("listitem")
    .map((li) => li.textContent?.replace(/\u00a0/g, " ").trim());
const click = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole("button", { name }));
const fill = async (user: ReturnType<typeof userEvent.setup>, label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await user.clear(field);
  if (value) await user.type(field, value);
};

beforeEach(() => vi.clearAllMocks());

describe("exibição", () => {
  it("separa tamanhos e adicionais e mostra o acréscimo em reais ('Sem acréscimo' quando é zero)", () => {
    setup();
    expect(rowsOf("Tamanhos")).toEqual(["PequenoSem acréscimo", "Grande+ R$ 4,00"]);
    expect(rowsOf("Adicionais")).toEqual(["Chantilly+ R$ 2,00"]);
  });

  it("explica o que cada tipo significa", () => {
    setup();
    expect(screen.getByText(/o cliente escolhe um/)).toBeInTheDocument();
    expect(screen.getByText(/escolhe quantos quiser/)).toBeInTheDocument();
  });

  it("estado vazio é diferente para quem gerencia e para quem só lê", () => {
    const { unmount } = render(<OptionsManager slug={SLUG} itemId={ITEM_ID} initial={[]} canManage />);
    expect(screen.getByText("Este item ainda não tem opções. Adicione abaixo.")).toBeInTheDocument();
    unmount();
    render(<OptionsManager slug={SLUG} itemId={ITEM_ID} initial={[]} canManage={false} />);
    expect(screen.getByText("Este item não tem opções.")).toBeInTheDocument();
  });

  it("equipe vê as opções sem nenhum controle", () => {
    setup({ canManage: false });
    expect(rowsOf("Tamanhos")).toHaveLength(2);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Adicionar opção" })).not.toBeInTheDocument();
  });
});

describe("adicionar", () => {
  const body = (b: object) => ({ params: { path }, body: b });

  it("adiciona um adicional com acréscimo em reais e limpa o formulário", async () => {
    client.POST.mockResolvedValue(ok(opt("o9", "addon", "Leite vegetal", 250, 1), 201));
    const user = setup();

    await user.selectOptions(screen.getByLabelText("Tipo"), "addon");
    await fill(user, "Nome", "  Leite vegetal ");
    await fill(user, "Acréscimo (R$)", "2,50");
    await click(user, "Adicionar opção");

    expect(client.POST).toHaveBeenCalledWith(
      "/admin/{slug}/items/{item_id}/options",
      body({ kind: "addon", name: "Leite vegetal", price_cents: 250 }),
    );
    await waitFor(() => expect(rowsOf("Adicionais")).toEqual(["Chantilly+ R$ 2,00", "Leite vegetal+ R$ 2,50"]));
    expect(screen.getByLabelText("Nome")).toHaveValue("");
    expect(screen.getByLabelText("Acréscimo (R$)")).toHaveValue("");
  });

  it("acréscimo em branco vale zero", async () => {
    client.POST.mockResolvedValue(ok(opt("o9", "size", "Médio", 0, 2), 201));
    const user = setup();
    await fill(user, "Nome", "Médio");
    await click(user, "Adicionar opção");

    expect(client.POST.mock.calls[0][1].body).toEqual({ kind: "size", name: "Médio", price_cents: 0 });
    await waitFor(() => expect(rowsOf("Tamanhos")).toHaveLength(3));
  });

  it("um tamanho novo entra no grupo dos tamanhos, antes dos adicionais", async () => {
    client.POST.mockResolvedValue(ok(opt("o9", "size", "Gigante", 800, 2), 201));
    const user = setup();
    await fill(user, "Nome", "Gigante");
    await fill(user, "Acréscimo (R$)", "8");
    await click(user, "Adicionar opção");

    await waitFor(() =>
      expect(rowsOf("Tamanhos")).toEqual(["PequenoSem acréscimo", "Grande+ R$ 4,00", "Gigante+ R$ 8,00"]),
    );
    expect(rowsOf("Adicionais")).toEqual(["Chantilly+ R$ 2,00"]);
  });

  it("nome em branco e acréscimo inválido são recusados antes de chamar a API", async () => {
    const user = setup();
    await fill(user, "Acréscimo (R$)", "dois reais");
    await click(user, "Adicionar opção");

    expect(screen.getByText("Informe o nome")).toBeInTheDocument();
    expect(screen.getByText("Use o formato 12,50")).toBeInTheDocument();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("nome repetido aparece no campo do nome", async () => {
    client.POST.mockResolvedValue(
      fail(409, { code: "option_name_taken", message: "Já existe uma opção com esse nome neste item" }),
    );
    const user = setup();
    await fill(user, "Nome", "Grande");
    await click(user, "Adicionar opção");

    expect(await screen.findByText("Já existe uma opção com esse nome neste item")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveAttribute("aria-invalid", "true");
    expect(rowsOf("Tamanhos")).toHaveLength(2);
  });

  it("validação da API vai para os campos certos (price_cents é o acréscimo)", async () => {
    client.POST.mockResolvedValue(
      fail(422, {
        code: "validation_error",
        message: "Dados inválidos",
        fields: [
          {
            field: "body.price_cents",
            code: "greater_than_equal",
            message: "Input should be greater than or equal to 0",
          },
        ],
      }),
    );
    const user = setup();
    await fill(user, "Nome", "X");
    await click(user, "Adicionar opção");

    expect(await screen.findByText("Informe um preço válido, por exemplo 12,50")).toBeInTheDocument();
  });

  it("erro de servidor vira alerta com o código de suporte", async () => {
    client.POST.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    const user = setup();
    await fill(user, "Nome", "X");
    await click(user, "Adicionar opção");

    expect(await screen.findByRole("alert")).toHaveTextContent("Código para o suporte: req-teste-0001");
  });

  it("sessão expirada leva ao login", async () => {
    client.POST.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    const user = setup();
    await fill(user, "Nome", "X");
    await click(user, "Adicionar opção");

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?expired=1"));
  });

  it(`no limite de ${MAX_OPTIONS_PER_ITEM} opções o formulário fica bloqueado, com aviso`, () => {
    const many = Array.from({ length: MAX_OPTIONS_PER_ITEM }, (_, i) => opt(`x${i}`, "addon", `Opção ${i}`, 0, i));
    setup({ initial: many });

    expect(screen.getByText(`Este item já tem o máximo de ${MAX_OPTIONS_PER_ITEM} opções.`)).toBeInTheDocument();
    expect(screen.getByText(`(${MAX_OPTIONS_PER_ITEM}/${MAX_OPTIONS_PER_ITEM})`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adicionar opção" })).toBeDisabled();
    expect(screen.getByLabelText("Nome")).toBeDisabled();
  });

  it("limite atingido em outra aba (409 option_limit_reached) vira alerta", async () => {
    client.POST.mockResolvedValue(
      fail(409, { code: "option_limit_reached", message: "Limite de 30 opções por item atingido" }),
    );
    const user = setup();
    await fill(user, "Nome", "X");
    await click(user, "Adicionar opção");

    expect(await screen.findByRole("alert")).toHaveTextContent("Limite de 30 opções por item atingido");
  });
});

describe("editar", () => {
  const patch = (id: string, b: object) => ({ params: { path: { ...path, option_id: id } }, body: b });

  it("edita o acréscimo e envia só o que mudou", async () => {
    client.PATCH.mockResolvedValue(ok(opt("o2", "size", "Grande", 500, 1)));
    const user = setup();

    await click(user, "Editar Grande");
    expect(screen.getByLabelText("Novo nome para Grande")).toHaveValue("Grande");
    expect(screen.getByLabelText("Novo acréscimo de Grande")).toHaveValue("4,00");
    await fill(user, "Novo acréscimo de Grande", "5");
    await click(user, "Salvar Grande");

    expect(client.PATCH).toHaveBeenCalledWith(
      "/admin/{slug}/items/{item_id}/options/{option_id}",
      patch("o2", { price_cents: 500 }),
    );
    await waitFor(() => expect(rowsOf("Tamanhos")).toEqual(["PequenoSem acréscimo", "Grande+ R$ 5,00"]));
  });

  it("renomear e mudar o preço ao mesmo tempo", async () => {
    client.PATCH.mockResolvedValue(ok(opt("o3", "addon", "Chantilly extra", 300)));
    const user = setup();
    await click(user, "Editar Chantilly");
    await fill(user, "Novo nome para Chantilly", "Chantilly extra");
    await fill(user, "Novo acréscimo de Chantilly", "3");
    await click(user, "Salvar Chantilly");

    expect(client.PATCH.mock.calls[0][1].body).toEqual({ name: "Chantilly extra", price_cents: 300 });
  });

  it("sem mudanças não chama a API; Esc cancela", async () => {
    const user = setup();
    await click(user, "Editar Grande");
    await click(user, "Salvar Grande");
    expect(client.PATCH).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Editar Grande" })).toBeInTheDocument();

    await click(user, "Editar Grande");
    await user.type(screen.getByLabelText("Novo nome para Grande"), "x{Escape}");
    expect(client.PATCH).not.toHaveBeenCalled();
    expect(rowsOf("Tamanhos")[1]).toBe("Grande+ R$ 4,00");
  });

  it("acréscimo inválido: mensagem na linha, nada enviado, edição continua aberta", async () => {
    const user = setup();
    await click(user, "Editar Grande");
    await fill(user, "Novo acréscimo de Grande", "abc");
    await click(user, "Salvar Grande");

    expect(await screen.findByRole("alert")).toHaveTextContent("Use o formato 12,50");
    expect(client.PATCH).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Novo acréscimo de Grande")).toBeInTheDocument();
  });

  it("nome repetido: erro na linha", async () => {
    client.PATCH.mockResolvedValue(
      fail(409, { code: "option_name_taken", message: "Já existe uma opção com esse nome neste item" }),
    );
    const user = setup();
    await click(user, "Editar Grande");
    await fill(user, "Novo nome para Grande", "Pequeno");
    await click(user, "Salvar Grande");

    expect(await screen.findByRole("alert")).toHaveTextContent("Já existe uma opção com esse nome neste item");
  });

  it("opção que já foi excluída em outro lugar (404) some com um aviso", async () => {
    client.PATCH.mockResolvedValue(fail(404, { code: "option_not_found", message: "Opção não encontrada" }));
    const user = setup();
    await click(user, "Editar Grande");
    await fill(user, "Novo acréscimo de Grande", "9");
    await click(user, "Salvar Grande");

    await waitFor(() => expect(rowsOf("Tamanhos")).toEqual(["PequenoSem acréscimo"]));
    expect(screen.getByText(/já não existe/)).toBeInTheDocument();
  });
});

describe("excluir", () => {
  it("pede confirmação e remove a opção", async () => {
    client.DELETE.mockResolvedValue(ok(undefined, 204));
    const user = setup();

    await click(user, "Excluir Chantilly");
    expect(screen.getByText("Excluir “Chantilly”?")).toBeInTheDocument();
    expect(client.DELETE).not.toHaveBeenCalled();
    await click(user, "Confirmar exclusão");

    expect(client.DELETE).toHaveBeenCalledWith("/admin/{slug}/items/{item_id}/options/{option_id}", {
      params: { path: { ...path, option_id: "o3" } },
    });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Adicionais" })).not.toBeInTheDocument()); // grupo vazio some
  });

  it("cancelar não exclui", async () => {
    const user = setup();
    await click(user, "Excluir Chantilly");
    await click(user, "Cancelar");

    expect(client.DELETE).not.toHaveBeenCalled();
    expect(rowsOf("Adicionais")).toHaveLength(1);
  });

  it("falha ao excluir mostra o erro e mantém a opção", async () => {
    client.DELETE.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    const user = setup();
    await click(user, "Excluir Chantilly");
    await click(user, "Confirmar exclusão");

    expect(await screen.findByRole("alert")).toHaveTextContent("Erro interno do servidor");
    expect(rowsOf("Adicionais")[0]).toMatch(/^Chantilly/);
  });

  it("opção que já não existe (404) some com um aviso", async () => {
    client.DELETE.mockResolvedValue(fail(404, { code: "option_not_found", message: "Opção não encontrada" }));
    const user = setup();
    await click(user, "Excluir Chantilly");
    await click(user, "Confirmar exclusão");

    await waitFor(() => expect(screen.queryByRole("region", { name: "Adicionais" })).not.toBeInTheDocument());
    expect(screen.getByText(/já não existe/)).toBeInTheDocument();
  });
});
