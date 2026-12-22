import { vi } from "vitest";

/** Respostas no formato do openapi-fetch, para simular `api.POST(...)`. */
export const ok = (data: unknown = {}, status = 200) => ({ data, response: new Response(null, { status }) });

export const fail = (status: number, error: { code: string; message: string; fields?: object[] }) => ({
  error: { error: { request_id: "req-teste-0001", ...error } },
  response: new Response(null, { status }),
});

/** Promessa que o teste resolve na hora que quiser (para observar o estado "enviando"). */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

export const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
