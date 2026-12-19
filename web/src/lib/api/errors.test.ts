import { describe, expect, it } from "vitest";

import { ApiError, isApiError, parseApiError } from "./errors";
import { unwrap } from "./unwrap";

const envelope = (error: object) => ({ error: { request_id: "req-123456", ...error } });

describe("parseApiError", () => {
  it("lê o envelope de erro da API", () => {
    const err = parseApiError(409, envelope({ code: "slug_taken", message: "Esse endereço já está em uso" }));

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 409,
      code: "slug_taken",
      message: "Esse endereço já está em uso",
      requestId: "req-123456",
      fields: [],
    });
    expect(err.is("slug_taken")).toBe(true);
    expect(err.is("email_taken")).toBe(false);
  });

  it("monta mensagens por campo sem o prefixo body. e mantém a primeira de cada campo", () => {
    const err = parseApiError(
      422,
      envelope({
        code: "validation_error",
        message: "Dados inválidos",
        fields: [
          { field: "body.email", code: "value_error", message: "e-mail inválido" },
          { field: "body.email", code: "other", message: "segunda mensagem" },
          { field: "body.password", code: "string_too_short", message: "senha curta" },
          { field: "query.limit", code: "less_than_equal", message: "máximo 100" },
        ],
      }),
    );

    expect(err.fieldMessages()).toEqual({
      email: "e-mail inválido",
      password: "senha curta",
      "query.limit": "máximo 100",
    });
  });

  it.each([500, 502, 503, 504])("trata %i sem envelope como API indisponível (vem do proxy)", (status) => {
    const err = parseApiError(status, "<html>Bad Gateway</html>");
    expect(err).toMatchObject({ status, code: "api_unavailable" });
  });

  it.each([
    ["corpo vazio", undefined],
    ["texto", "Internal Server Error"],
    ["objeto sem error", { detail: "x" }],
    ["error sem code", { error: { message: "x" } }],
    ["code que não é texto", { error: { code: 7, message: "x" } }],
    ["error nulo", { error: null }],
  ])("não confunde %s com o formato da API", (_nome, body) => {
    expect(parseApiError(400, body)).toMatchObject({ status: 400, code: "unknown_error" });
  });

  it("um 500 COM envelope continua sendo erro da API, não indisponibilidade", () => {
    const err = parseApiError(500, envelope({ code: "internal_error", message: "Erro interno do servidor" }));
    expect(err).toMatchObject({ status: 500, code: "internal_error", requestId: "req-123456" });
  });
});

describe("isApiError", () => {
  it("reconhece só ApiError", () => {
    expect(isApiError(new ApiError({ status: 400, code: "x", message: "y" }))).toBe(true);
    expect(isApiError(new Error("y"))).toBe(false);
    expect(isApiError(null)).toBe(false);
  });
});

describe("unwrap", () => {
  const ok = (data: unknown, status = 200) => ({ data, response: new Response(null, { status }) });

  it("devolve os dados quando a resposta é de sucesso", async () => {
    await expect(unwrap(Promise.resolve(ok({ id: 1 })))).resolves.toEqual({ id: 1 });
  });

  it("aceita resposta sem corpo (204)", async () => {
    await expect(unwrap(Promise.resolve(ok(undefined, 204)))).resolves.toBeUndefined();
  });

  it("lança ApiError com o código da API quando a resposta é de erro", async () => {
    const failed = {
      error: envelope({ code: "category_not_empty", message: "A categoria ainda tem itens" }),
      response: new Response(null, { status: 409 }),
    };
    await expect(unwrap(Promise.resolve(failed))).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      code: "category_not_empty",
    });
  });

  it("converte falha de rede em ApiError(network_error)", async () => {
    await expect(unwrap(Promise.reject(new TypeError("fetch failed")))).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });
  });

  it("converte resposta de erro que não é da API em erro genérico", async () => {
    const failed = { error: "<html>Bad Gateway</html>", response: new Response(null, { status: 502 }) };
    await expect(unwrap(Promise.resolve(failed))).rejects.toMatchObject({ code: "api_unavailable" });
  });
});
