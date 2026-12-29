// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { fail, ok, router } from "@/test/helpers";

const post = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: { POST: post } }));

import { RegisterForm } from "./register-form";

beforeEach(() => vi.clearAllMocks());

async function fill(fields: Record<string, string>) {
  const user = userEvent.setup();
  for (const [label, value] of Object.entries(fields)) await user.type(screen.getByLabelText(label), value);
  await user.click(screen.getByRole("button", { name: "Criar conta" }));
}

const base = { "E-mail": "ana@example.com", Senha: "senha-forte-123" };

describe("RegisterForm", () => {
  it("cria a conta com a cafeteria, entra e vai para o painel", async () => {
    post.mockResolvedValue(ok());
    render(<RegisterForm />);

    await fill({ ...base, "Seu nome (opcional)": "Ana", "Nome da cafeteria (opcional)": "Café Central" });

    expect(post).toHaveBeenNthCalledWith(1, "/auth/register", {
      body: {
        email: "ana@example.com",
        password: "senha-forte-123",
        full_name: "Ana",
        cafe_name: "Café Central",
        cafe_slug: null,
      },
    });
    expect(post).toHaveBeenNthCalledWith(2, "/auth/login", {
      body: { email: "ana@example.com", password: "senha-forte-123" },
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/painel"));
  });

  it("campos opcionais em branco vão como nulo, não como texto vazio", async () => {
    post.mockResolvedValue(ok());
    render(<RegisterForm />);

    await fill(base);

    expect(post).toHaveBeenNthCalledWith(1, "/auth/register", {
      body: {
        email: "ana@example.com",
        password: "senha-forte-123",
        full_name: null,
        cafe_name: null,
        cafe_slug: null,
      },
    });
  });

  it("mostra e-mail já cadastrado no próprio campo, sem alerta geral e sem tentar o login", async () => {
    post.mockResolvedValue(fail(409, { code: "email_taken", message: "E-mail já cadastrado" }));
    render(<RegisterForm />);

    await fill(base);

    expect(await screen.findByText("E-mail já cadastrado")).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["slug_taken", "Esse endereço já está em uso"],
    ["slug_reserved", "Esse endereço é reservado"],
  ])("mostra %s junto do campo de endereço", async (code, message) => {
    post.mockResolvedValue(fail(code === "slug_taken" ? 409 : 422, { code, message }));
    render(<RegisterForm />);

    await fill({ ...base, "Nome da cafeteria (opcional)": "Café", "Endereço do cardápio (opcional)": "admin" });

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText("Endereço do cardápio (opcional)")).toHaveAttribute("aria-invalid", "true");
  });

  it("senha curta: mensagem em português no campo da senha", async () => {
    post.mockResolvedValue(
      fail(422, {
        code: "validation_error",
        message: "Dados inválidos",
        fields: [
          { field: "body.password", code: "string_too_short", message: "String should have at least 8 characters" },
        ],
      }),
    );
    render(<RegisterForm />);

    await fill({ ...base, Senha: "curta" });

    expect(await screen.findByText("A senha precisa ter pelo menos 8 caracteres")).toBeInTheDocument();
  });

  it("se a conta foi criada mas o login falhou, manda para a tela de login", async () => {
    post.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new TypeError("fetch failed"));
    render(<RegisterForm />);

    await fill(base);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(router.replace).not.toHaveBeenCalledWith("/painel");
  });

  it("erro inesperado vira alerta geral", async () => {
    post.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    render(<RegisterForm />);

    await fill(base);

    expect(await screen.findByRole("alert")).toHaveTextContent("Erro interno do servidor");
  });
});
