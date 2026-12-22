import { ApiError, isApiError } from "./api/errors";

/** Qualquer coisa lançada durante o envio vira ApiError (erro que não é da API vira erro genérico). */
export function toApiError(error: unknown): ApiError {
  return isApiError(error) ? error : new ApiError({ status: 0, code: "unknown_error", message: "Erro inesperado" });
}
