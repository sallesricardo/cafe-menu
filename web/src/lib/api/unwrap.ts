import { ApiError, parseApiError } from "./errors";

type Result<T> = { data?: T; error?: unknown; response: Response };

/**
 * Transforma o resultado do openapi-fetch (`{ data, error, response }`) em "devolve os dados ou lança
 * `ApiError`", para o chamador tratar o erro em um só lugar:
 *
 *   const me = await unwrap(api.GET("/auth/me"));
 */
export async function unwrap<T>(request: Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await request;
  } catch {
    throw new ApiError({ status: 0, code: "network_error", message: "Não foi possível conectar ao servidor" });
  }
  if (!result.response.ok) throw parseApiError(result.response.status, result.error);
  return result.data as T;
}
