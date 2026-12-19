import type { components } from "./schema";

type ErrorBody = components["schemas"]["ErrorBody"];

export type FieldError = { field: string; code: string; message: string };

/**
 * Erro devolvido pela API (formato `{"error": {code, message, request_id, fields?}}`, ver README)
 * ou gerado aqui quando a resposta não veio dela (proxy fora do ar, sem rede...).
 * A interface decide o que mostrar pelo `code`, que é estável; `message` é só um texto padrão.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;
  readonly fields: FieldError[];

  constructor(init: { status: number; code: string; message: string; requestId?: string; fields?: FieldError[] }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
    this.fields = init.fields ?? [];
  }

  /** Mensagem por campo, para formulários: `{ email: "...", password: "..." }` (sem o prefixo `body.`). */
  fieldMessages(): Record<string, string> {
    const messages: Record<string, string> = {};
    for (const { field, message } of this.fields) {
      const key = field.replace(/^body\./, "");
      messages[key] ??= message; // a primeira mensagem de cada campo basta
    }
    return messages;
  }

  is(code: string): boolean {
    return this.code === code;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

function readEnvelope(body: unknown): ErrorBody | null {
  if (typeof body !== "object" || body === null || !("error" in body)) return null;
  const error = (body as { error: unknown }).error;
  if (typeof error !== "object" || error === null) return null;
  const { code, message } = error as Record<string, unknown>;
  return typeof code === "string" && typeof message === "string" ? (error as ErrorBody) : null;
}

/** Converte o corpo de uma resposta de erro em `ApiError`, mesmo que não seja o formato da API. */
export function parseApiError(status: number, body: unknown): ApiError {
  const envelope = readEnvelope(body);
  if (envelope) {
    return new ApiError({
      status,
      code: envelope.code,
      message: envelope.message,
      requestId: envelope.request_id,
      fields: envelope.fields ?? [],
    });
  }
  // A API sempre responde erro de servidor com o envelope (`internal_error`). Um 5xx SEM envelope vem
  // do caminho até ela: o proxy do Next responde 500 em texto puro quando a API está fora do ar.
  if (status >= 500) {
    return new ApiError({ status, code: "api_unavailable", message: "A API está indisponível no momento" });
  }
  return new ApiError({ status, code: "unknown_error", message: "Erro inesperado" });
}
