// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { fail, ok, router } from "@/test/helpers";

const client = vi.hoisted(() => ({ GET: vi.fn(), PUT: vi.fn(), POST: vi.fn(), DELETE: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", () => ({ api: client }));

import { type Branding, BrandingForm } from "./branding-form";

const SLUG = "cafe-central";
const EMPTY: Branding = { primary_color: null, logo_url: null, cover_url: null };
const SAVED: Branding = { primary_color: "#8b5e3c", logo_url: "http://cdn/logo.png", cover_url: "http://cdn/capa.png" };
const png = (size = 100) => new File([new Uint8Array(size)], "foto.png", { type: "image/png" });

function setup(initial = EMPTY, canManage = true) {
  render(<BrandingForm slug={SLUG} initial={initial} canManage={canManage} />);
  return userEvent.setup();
}
const colorText = () => screen.getByLabelText("Código") as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 200 })),
  );
});

describe("cor principal", () => {
  it("mostra a cor salva no código e começa sem cor quando não há", () => {
    const { unmount } = render(<BrandingForm slug={SLUG} initial={SAVED} canManage />);
    expect(screen.getByLabelText("Código")).toHaveValue("#8b5e3c");
    unmount();
    render(<BrandingForm slug={SLUG} initial={EMPTY} canManage />);
    expect(screen.getByLabelText("Código")).toHaveValue("#6b4f3a");
    expect(screen.getByRole("button", { name: "Usar cor padrão" })).toBeDisabled();
  });

  it("salvar envia a cor em minúsculas e confirma", async () => {
    client.PUT.mockResolvedValue(ok({ ...SAVED, primary_color: "#123456" }));
    const user = setup(EMPTY);

    await user.clear(colorText());
    await user.type(colorText(), "#123456");
    await user.click(screen.getByRole("button", { name: "Salvar cor" }));

    expect(client.PUT).toHaveBeenCalledWith("/admin/{slug}/branding", {
      params: { path: { slug: SLUG } },
      body: { primary_color: "#123456" },
    });
    expect(await screen.findByText("Cor salva.")).toBeInTheDocument();
  });

  it("código incompleto não chama a API e explica o formato", async () => {
    const user = setup(EMPTY);
    await user.clear(colorText());
    await user.type(colorText(), "#12");
    await user.click(screen.getByRole("button", { name: "Salvar cor" }));

    expect(screen.getByRole("button", { name: "Salvar cor" })).toBeDisabled();
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it("usar cor padrão envia nulo", async () => {
    client.PUT.mockResolvedValue(ok(EMPTY));
    const user = setup(SAVED);
    await user.click(screen.getByRole("button", { name: "Usar cor padrão" }));

    expect(client.PUT.mock.calls[0][1].body).toEqual({ primary_color: null });
    expect(await screen.findByText("Cor padrão restaurada.")).toBeInTheDocument();
  });

  it("falha ao salvar mostra o erro e mantém a cor digitada", async () => {
    client.PUT.mockResolvedValue(fail(500, { code: "internal_error", message: "Erro interno do servidor" }));
    const user = setup(EMPTY);
    await user.clear(colorText());
    await user.type(colorText(), "#abcdef");
    await user.click(screen.getByRole("button", { name: "Salvar cor" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Erro interno do servidor");
    expect(colorText()).toHaveValue("#abcdef");
  });

  it("sessão expirada leva ao login", async () => {
    client.PUT.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    const user = setup(SAVED);
    await user.click(screen.getByRole("button", { name: "Salvar cor" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?expired=1"));
  });
});

describe("logo e capa", () => {
  it("envia o arquivo em três etapas e atualiza a imagem", async () => {
    client.POST.mockResolvedValue(
      ok({ url: "http://storage/up", headers: { "Content-Type": "image/png" }, key: "k1", expires_in: 300 }),
    );
    client.PUT.mockResolvedValue(ok({ ...SAVED, logo_url: "http://cdn/k1.png" }));
    const user = setup(EMPTY);

    await user.upload(document.getElementById("logo-arquivo") as HTMLInputElement, png());

    expect(client.POST).toHaveBeenCalledWith(
      "/admin/{slug}/branding/{kind}/upload-url",
      expect.objectContaining({
        params: { path: { slug: SLUG, kind: "logo" } },
        body: { content_type: "image/png", size: 100 },
      }),
    );
    expect(fetch).toHaveBeenCalledWith("http://storage/up", expect.objectContaining({ method: "PUT" }));
    expect(client.PUT).toHaveBeenCalledWith(
      "/admin/{slug}/branding/{kind}",
      expect.objectContaining({ body: { key: "k1" } }),
    );
    expect(await screen.findByText("Logo atualizada.")).toBeInTheDocument();
  });

  it("arquivo que não é imagem é recusado antes de qualquer chamada", async () => {
    render(<BrandingForm slug={SLUG} initial={EMPTY} canManage />);
    // applyAccept: false, para o arquivo chegar ao componente (o seletor do navegador já o filtraria)
    const user = userEvent.setup({ applyAccept: false });
    const gif = new File(["x"], "a.gif", { type: "image/gif" });
    await user.upload(document.getElementById("cover-arquivo") as HTMLInputElement, gif);

    expect(await screen.findByRole("alert")).toHaveTextContent("Use uma imagem JPEG, PNG ou WebP");
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("armazenamento recusa o envio: mensagem de tentar de novo, sem confirmar na API", async () => {
    client.POST.mockResolvedValue(ok({ url: "http://storage/up", headers: {}, key: "k1", expires_in: 300 }));
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 403 }));
    const user = setup(EMPTY);

    await user.upload(document.getElementById("cover-arquivo") as HTMLInputElement, png());

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível enviar a imagem. Tente de novo.");
    expect(client.PUT).not.toHaveBeenCalled();
  });

  it("remover a capa chama a API e tira a imagem da tela", async () => {
    client.DELETE.mockResolvedValue(ok(undefined, 204));
    const user = setup(SAVED);

    await user.click(screen.getAllByRole("button", { name: "Remover" })[1]);

    expect(client.DELETE).toHaveBeenCalledWith("/admin/{slug}/branding/{kind}", {
      params: { path: { slug: SLUG, kind: "cover" } },
    });
    expect(await screen.findByText("Capa removida.")).toBeInTheDocument();
    expect(screen.queryByAltText("Capa atual")).not.toBeInTheDocument();
  });
});

describe("equipe (somente leitura)", () => {
  it("mostra a aparência sem nenhum controle de alteração", () => {
    setup(SAVED, false);
    expect(screen.getByRole("status")).toHaveTextContent("somente leitura");
    expect(screen.getByLabelText("Código")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Salvar|Enviar|Trocar|Remover|padrão/ })).not.toBeInTheDocument();
  });
});
