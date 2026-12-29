// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { deferred, fail, ok, router } from "@/test/helpers";

const search = vi.hoisted(() => ({ value: new URLSearchParams() }));
const post = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => search.value }));
vi.mock("@/lib/api/client", () => ({ api: { POST: post } }));

import { LoginForm } from "./login-form";

async function fillAndSubmit(email = "ana@example.com", password = "senha-forte-123") {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("E-mail"), email);
  await user.type(screen.getByLabelText("Senha"), password);
  await user.click(screen.getByRole("button", { name: "Entrar" }));
}

/** Simula abrir /login?<query> (o `next` é lido de window.location no envio). */
function openLogin(query = "") {
  window.history.replaceState({}, "", `/login${query}`);
}

beforeEach(() => {
  search.value = new URLSearchParams();
  openLogin();
  vi.clearAllMocks();
});

describe("LoginForm", () => {
  it("envia e-mail e senha e vai para o painel", async () => {
    post.mockResolvedValue(ok({ id: "1" }));
    render(<LoginForm />);

    await fillAndSubmit();

    expect(post).toHaveBeenCalledWith("/auth/login", {
      body: { email: "ana@example.com", password: "senha-forte-123" },
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/painel"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("volta para o destino pedido quando é um caminho interno", async () => {
    openLogin("?next=%2Fpainel%2Fmeu-cafe");
    post.mockResolvedValue(ok());
    render(<LoginForm />);

    await fillAndSubmit();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/painel/meu-cafe"));
  });

  it.each(["https://site-malicioso.com", "//site-malicioso.com", "javascript:alert(1)"])(
    "ignora o destino externo %s (open redirect)",
    async (next) => {
      openLogin(`?next=${encodeURIComponent(next)}`);
      post.mockResolvedValue(ok());
      render(<LoginForm />);

      await fillAndSubmit();

      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/painel"));
      expect(router.replace).not.toHaveBeenCalledWith(next);
    },
  );

  it("mostra credenciais inválidas como alerta e não navega", async () => {
    post.mockResolvedValue(fail(401, { code: "invalid_credentials", message: "E-mail ou senha inválidos" }));
    render(<LoginForm />);

    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha inválidos");
    expect(router.replace).not.toHaveBeenCalled();
    // o formulário volta a ficar utilizável e o e-mail digitado continua lá
    expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
    expect(screen.getByLabelText("E-mail")).toHaveValue("ana@example.com");
  });

  it("mostra os erros de validação junto de cada campo, em português", async () => {
    post.mockResolvedValue(
      fail(422, {
        code: "validation_error",
        message: "Dados inválidos",
        fields: [{ field: "body.email", code: "value_error", message: "value is not a valid email address" }],
      }),
    );
    render(<LoginForm />);

    await fillAndSubmit("nao-e-email");

    const email = screen.getByLabelText("E-mail");
    expect(await screen.findByText("Informe um e-mail válido")).toBeInTheDocument();
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription("Informe um e-mail válido");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // erro de campo não vira alerta geral
  });

  it("mostra o código de suporte em erro de servidor", async () => {
    post.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    render(<LoginForm />);

    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent("Código para o suporte: req-teste-0001");
  });

  it("avisa quando não consegue falar com o servidor", async () => {
    post.mockRejectedValue(new TypeError("fetch failed"));
    render(<LoginForm />);

    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível conectar ao servidor");
  });

  it("desabilita o envio enquanto espera e não envia duas vezes", async () => {
    const pending = deferred<ReturnType<typeof ok>>();
    post.mockReturnValue(pending.promise);
    render(<LoginForm />);

    await fillAndSubmit();

    const button = screen.getByRole("button", { name: "Entrando…" });
    expect(button).toBeDisabled();
    expect(screen.getByLabelText("E-mail")).toBeDisabled();
    await userEvent.setup().click(button);
    fireEvent.submit(button.closest("form")!); // Enter no campo também envia: a guarda precisa segurar
    expect(post).toHaveBeenCalledTimes(1);

    pending.resolve(ok());
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
  });

  it("limpa o erro anterior ao tentar de novo", async () => {
    post.mockResolvedValueOnce(fail(401, { code: "invalid_credentials", message: "E-mail ou senha inválidos" }));
    render(<LoginForm />);
    await fillAndSubmit();
    await screen.findByRole("alert");

    post.mockResolvedValueOnce(ok());
    await userEvent.setup().click(screen.getByRole("button", { name: "Entrar" }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/painel"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("avisa que a sessão expirou quando o painel mandou para cá (?expired=1)", () => {
    search.value = new URLSearchParams({ expired: "1" });
    render(<LoginForm />);
    expect(screen.getByText("Sua sessão expirou. Entre novamente para continuar.")).toBeInTheDocument();
  });

  it("sem ?expired não mostra o aviso", () => {
    render(<LoginForm />);
    expect(screen.queryByText(/sessão expirou/)).not.toBeInTheDocument();
  });

  it("o aviso de sessão expirada some quando aparece um erro de login", async () => {
    search.value = new URLSearchParams({ expired: "1" });
    post.mockResolvedValue(fail(401, { code: "invalid_credentials", message: "E-mail ou senha inválidos" }));
    render(<LoginForm />);

    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha inválidos");
    expect(screen.queryByText("Sua sessão expirou. Entre novamente para continuar.")).not.toBeInTheDocument();
  });

  it("o formulário já vem no HTML do servidor, sem depender do JavaScript do navegador", async () => {
    // Garante que o formulário não depende de efeito/estado do navegador para existir. O defeito específico
    // do Next (useSearchParams() dentro do formulário deixa só um placeholder no HTML) não se reproduz aqui,
    // porque o vitest simula esse hook: quem o pega é o `npm run smoke:dev`, que olha o HTML real do Next.
    const { renderToString } = await import("react-dom/server");
    const html = renderToString(<LoginForm />);

    expect(html).toContain("<form");
    expect(html).toContain("E-mail");
    expect(html).toContain("Senha");
    expect(html).toContain("Entrar");
  });
});
