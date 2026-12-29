// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/test/dom";
import { fail, ok } from "@/test/helpers";

const client = vi.hoisted(() => ({ POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: client }));

import { useItemImage } from "./use-item-image";

const ITEM = { id: "i1", name: "Latte", image_url: "http://cdn/x.png" } as const;
const png = () => new File([new Uint8Array([1, 2, 3])], "foto.png", { type: "image/png" });
const setup = (initialUrl: string | null = null) => {
  const onUpdated = vi.fn();
  const onMessage = vi.fn();
  const onUnauthenticated = vi.fn();
  const hook = renderHook(() =>
    useItemImage({ slug: "cafe", itemId: "i1", initialUrl, onUpdated, onMessage, onUnauthenticated }),
  );
  return { ...hook, onUpdated, onMessage, onUnauthenticated };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 200 })),
  );
});

describe("useItemImage", () => {
  it("começa com a foto atual do item", () => {
    const { result } = setup("http://cdn/atual.png");
    expect(result.current.imageUrl).toBe("http://cdn/atual.png");
  });

  it("envia a foto em duas etapas e atualiza o item", async () => {
    client.POST.mockResolvedValue(
      ok({ url: "http://storage/up", headers: { "Content-Type": "image/png" }, key: "k1", expires_in: 300 }),
    );
    client.PUT.mockResolvedValue(ok({ ...ITEM, image_url: "http://cdn/k1.png" }));
    const { result, onUpdated, onMessage } = setup();

    await act(() => result.current.choose(png()));

    expect(client.POST).toHaveBeenCalledWith(
      "/admin/{slug}/items/{item_id}/image/upload-url",
      expect.objectContaining({ body: { content_type: "image/png", size: 3 } }),
    );
    expect(fetch).toHaveBeenCalledWith("http://storage/up", expect.objectContaining({ method: "PUT" }));
    expect(client.PUT).toHaveBeenCalledWith(
      "/admin/{slug}/items/{item_id}/image",
      expect.objectContaining({ body: { key: "k1" } }),
    );
    expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ image_url: "http://cdn/k1.png" }));
    expect(onMessage).toHaveBeenCalledWith("Imagem atualizada.");
    expect(result.current.imageUrl).toBe("http://cdn/k1.png");
    expect(result.current.imageBusy).toBe(false);
  });

  it("arquivo inválido é recusado antes de qualquer chamada", async () => {
    const { result } = setup();
    await act(() => result.current.choose(new File(["x"], "a.gif", { type: "image/gif" })));
    expect(result.current.imageError).toBe("Use uma imagem JPEG, PNG ou WebP");
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("falha do envio ao armazenamento mostra erro e não confirma na API", async () => {
    client.POST.mockResolvedValue(ok({ url: "http://storage/up", headers: {}, key: "k1", expires_in: 300 }));
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 403 }));
    const { result, onUpdated } = setup();

    await act(() => result.current.choose(png()));

    expect(result.current.imageError).toBe("Não foi possível enviar a imagem. Tente de novo.");
    expect(client.PUT).not.toHaveBeenCalled();
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("sessão expirada chama onUnauthenticated", async () => {
    client.POST.mockResolvedValue(fail(401, { code: "unauthenticated", message: "Não autenticado" }));
    const { result, onUnauthenticated } = setup();

    await act(() => result.current.choose(png()));

    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it("remove a foto e avisa", async () => {
    client.DELETE.mockResolvedValue(ok(undefined, 204));
    const { result, onMessage } = setup("http://cdn/atual.png");

    await act(() => result.current.remove());

    expect(client.DELETE).toHaveBeenCalledWith("/admin/{slug}/items/{item_id}/image", expect.anything());
    expect(result.current.imageUrl).toBeNull();
    expect(onMessage).toHaveBeenCalledWith("Imagem removida.");
  });

  it("sem item salvo (criação) não envia nada", async () => {
    const onUpdated = vi.fn();
    const { result } = renderHook(() =>
      useItemImage({
        slug: "cafe",
        itemId: null,
        initialUrl: null,
        onUpdated,
        onMessage: vi.fn(),
        onUnauthenticated: vi.fn(),
      }),
    );
    await act(() => result.current.choose(png()));
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("não envia duas vezes enquanto uma troca está em andamento", async () => {
    let finish!: (v: unknown) => void;
    client.POST.mockReturnValue(new Promise((r) => (finish = r)));
    const { result } = setup();

    act(() => {
      void result.current.choose(png());
    });
    await waitFor(() => expect(result.current.imageBusy).toBe(true));
    await act(() => result.current.choose(png()));
    expect(client.POST).toHaveBeenCalledTimes(1);
    finish(fail(500, { code: "internal_error", message: "x" }));
  });
});
