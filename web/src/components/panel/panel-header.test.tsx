// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { fail, ok, router } from "@/test/helpers";

const post = vi.hoisted(() => vi.fn());
const params = vi.hoisted(() => ({ value: {} as { slug?: string } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, useParams: () => params.value }));
vi.mock("@/lib/api/client", () => ({ api: { POST: post } }));

import { PanelHeader } from "./panel-header";

const user = { email: "ana@example.com", name: "Ana" };
const cafes = [
  { tenant_id: "1", slug: "cafe-central", name: "Café Central", role: "owner" },
  { tenant_id: "2", slug: "padaria-sol", name: "Padaria Sol", role: "staff" },
];

beforeEach(() => {
  params.value = {};
  vi.clearAllMocks();
});

describe("PanelHeader", () => {
  it("lista as cafeterias com o papel em português e marca a que está aberta", () => {
    params.value = { slug: "padaria-sol" };
    render(<PanelHeader user={user} memberships={cafes} />);

    const select = screen.getByLabelText("Cafeteria");
    expect(select).toHaveValue("padaria-sol");
    expect(screen.getByRole("option", { name: "Café Central (Dono)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Padaria Sol (Equipe)" })).toBeInTheDocument();
  });

  it("trocar de cafeteria navega para o painel dela", async () => {
    params.value = { slug: "cafe-central" };
    render(<PanelHeader user={user} memberships={cafes} />);

    await userEvent.setup().selectOptions(screen.getByLabelText("Cafeteria"), "padaria-sol");

    expect(router.push).toHaveBeenCalledWith("/painel/padaria-sol");
  });

  it("fora de uma cafeteria pede para escolher (opção desabilitada)", () => {
    render(<PanelHeader user={user} memberships={cafes} />);
    expect(screen.getByRole("option", { name: "Escolha a cafeteria" })).toBeDisabled();
  });

  it("sem cafeterias não mostra o seletor", () => {
    render(<PanelHeader user={user} memberships={[]} />);
    expect(screen.queryByLabelText("Cafeteria")).not.toBeInTheDocument();
  });

  it("mostra o nome do usuário, ou o e-mail quando não há nome", () => {
    const { unmount } = render(<PanelHeader user={user} memberships={[]} />);
    expect(screen.getByText("Ana")).toBeInTheDocument();
    unmount();
    render(<PanelHeader user={{ email: "bruno@example.com", name: null }} memberships={[]} />);
    expect(screen.getByText("bruno@example.com")).toBeInTheDocument();
  });

  it("sair chama a API, vai para o login e atualiza a tela", async () => {
    post.mockResolvedValue(ok(undefined, 204));
    render(<PanelHeader user={user} memberships={cafes} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));

    expect(post).toHaveBeenCalledWith("/auth/logout");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("se a API não confirmar a saída, avisa e NÃO finge que saiu", async () => {
    post.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    render(<PanelHeader user={user} memberships={cafes} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível sair: Erro interno do servidor");
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sair" })).toBeEnabled();
  });
});
