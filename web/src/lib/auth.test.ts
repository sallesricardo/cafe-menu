import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<object>()), cache: <T>(fn: T) => fn }));
vi.mock("./api/server", () => ({ authedServerApi: async () => ({ GET: get }) }));

import { getMe } from "./auth";

const me = { id: "1", email: "ana@example.com", full_name: "Ana", memberships: [] };
const response = (status: number) => new Response(null, { status });

beforeEach(() => vi.clearAllMocks());

describe("getMe", () => {
  it("devolve o usuário quando a sessão é válida", async () => {
    get.mockResolvedValue({ data: me, response: response(200) });
    await expect(getMe()).resolves.toEqual(me);
    expect(get).toHaveBeenCalledWith("/auth/me");
  });

  it("devolve null quando a sessão não vale (401)", async () => {
    get.mockResolvedValue({
      error: { error: { code: "unauthenticated", message: "Não autenticado", request_id: "r1" } },
      response: response(401),
    });
    await expect(getMe()).resolves.toBeNull();
  });

  it("não confunde falha da API com falta de sessão: lança ApiError", async () => {
    get.mockResolvedValue({
      error: { error: { code: "internal_error", message: "Erro interno", request_id: "req-9" } },
      response: response(500),
    });
    await expect(getMe()).rejects.toMatchObject({ name: "ApiError", code: "internal_error", requestId: "req-9" });
  });

  it("API fora do ar (5xx sem envelope) lança api_unavailable, sem tratar como sessão expirada", async () => {
    get.mockResolvedValue({ error: "Internal Server Error", response: response(500) });
    await expect(getMe()).rejects.toMatchObject({ code: "api_unavailable" });
  });
});
