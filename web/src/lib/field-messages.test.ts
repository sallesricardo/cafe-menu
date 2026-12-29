import { describe, expect, it } from "vitest";

import { ApiError } from "./api/errors";
import { localizedFieldMessages } from "./field-messages";

const withFields = (fields: { field: string; code: string; message: string }[]) =>
  new ApiError({ status: 422, code: "validation_error", message: "Dados inválidos", fields });

describe("localizedFieldMessages", () => {
  it("traduz os códigos conhecidos pelo campo e pelo tipo de erro", () => {
    const messages = localizedFieldMessages(
      withFields([
        { field: "body.email", code: "value_error", message: "value is not a valid email address" },
        { field: "body.password", code: "string_too_short", message: "String should have at least 8 characters" },
        { field: "body.cafe_slug", code: "string_pattern_mismatch", message: "String should match pattern" },
        { field: "body.name", code: "missing", message: "Field required" },
      ]),
    );

    expect(messages).toEqual({
      email: "Informe um e-mail válido",
      password: "A senha precisa ter pelo menos 8 caracteres",
      cafe_slug: "Use letras minúsculas, números e hífens, sem começar nem terminar com hífen",
      name: "Campo obrigatório",
    });
  });

  it("usa o texto da API quando não conhece o código", () => {
    const messages = localizedFieldMessages(
      withFields([{ field: "body.x", code: "codigo_novo", message: "texto da API" }]),
    );
    expect(messages).toEqual({ x: "texto da API" });
  });

  it("guarda só a primeira mensagem de cada campo", () => {
    const messages = localizedFieldMessages(
      withFields([
        { field: "body.name", code: "missing", message: "a" },
        { field: "body.name", code: "string_too_long", message: "b" },
      ]),
    );
    expect(messages).toEqual({ name: "Campo obrigatório" });
  });

  it("mantém campos de query e caminho com o prefixo", () => {
    const messages = localizedFieldMessages(
      withFields([{ field: "query.limit", code: "less_than_equal", message: "máx 100" }]),
    );
    expect(messages).toEqual({ "query.limit": "máx 100" });
  });

  it("qualquer erro do preço (que a API recebe em centavos) vira orientação em reais", () => {
    const messages = localizedFieldMessages(
      withFields([
        {
          field: "body.price_cents",
          code: "less_than_equal",
          message: "Input should be less than or equal to 10000000",
        },
      ]),
    );
    expect(messages).toEqual({ price_cents: "Informe um preço válido, por exemplo 12,50" });
  });
});
