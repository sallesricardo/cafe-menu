export const DEFAULT_AFTER_LOGIN = "/painel";

/**
 * Valida o parâmetro `?next=` do login antes de redirecionar para ele.
 *
 * Só aceita caminhos internos. Sem isso, um link `/login?next=https://site-malicioso.com` mandaria o
 * usuário, já autenticado, para fora do sistema (open redirect). Qualquer coisa suspeita vira o padrão.
 */
export function safeNext(value: string | null | undefined, fallback = DEFAULT_AFTER_LOGIN): string {
  if (!value || !value.startsWith("/")) return fallback; // não é um caminho (http://..., javascript:..., vazio)
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback; // "//host" e "/\host" viram outro site
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback; // caracteres de controle (CR/LF, tab...)
  try {
    const url = new URL(value, "http://interno.invalid");
    if (url.origin !== "http://interno.invalid") return fallback; // o parser resolveu para outro host
  } catch {
    return fallback;
  }
  return value;
}
