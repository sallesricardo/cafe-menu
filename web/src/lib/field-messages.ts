import type { ApiError, FieldError } from "./api/errors";

/**
 * Mensagens de campo em português. A API devolve o texto do validador (em inglês) e um `code` estável;
 * a interface decide a mensagem pelo código e só cai no texto da API quando não conhece o código.
 */
function messageFor({ field, code, message }: FieldError): string {
  const name = field.split(".").pop() ?? field;
  // O preço chega à API em centavos inteiros; qualquer recusa dela vira orientação no formato que a pessoa digita
  if (name === "price_cents") return "Informe um preço válido, por exemplo 12,50";
  switch (code) {
    case "missing":
      return "Campo obrigatório";
    case "string_too_short":
      return name === "password" ? "A senha precisa ter pelo menos 8 caracteres" : "Texto curto demais";
    case "string_too_long":
      return "Texto longo demais";
    case "string_pattern_mismatch":
      return name === "slug" || name === "cafe_slug"
        ? "Use letras minúsculas, números e hífens, sem começar nem terminar com hífen"
        : "Formato inválido";
    case "value_error":
      return name === "email" ? "Informe um e-mail válido" : "Valor inválido";
    default:
      return message;
  }
}

/** `{ email: "...", password: "..." }` em português, a primeira mensagem de cada campo. */
export function localizedFieldMessages(error: ApiError): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const field of error.fields) {
    const key = field.field.replace(/^body\./, "");
    messages[key] ??= messageFor(field);
  }
  return messages;
}
