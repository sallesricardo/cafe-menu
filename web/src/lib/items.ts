import type { components } from "./api/schema";

export type Item = components["schemas"]["ItemOut"];
export type Option = components["schemas"]["OptionOut"];
export type CategoryRef = { id: string; name: string };

export const PAGE_SIZE = 100; // máximo que a API aceita por página
export const MAX_PAGES = 10; // trava de segurança: no máximo 1.000 itens por tela
/** Mesmo limite da API (api/app/routers/admin_items.py: MAX_OPTIONS_PER_ITEM). */
export const MAX_OPTIONS_PER_ITEM = 30;

type Page<T> = { data: T[]; total: number };

/**
 * Percorre todas as páginas de uma listagem paginada da API (`limit`/`offset`).
 * Para quando já tem `total` itens, quando uma página vem vazia (evita laço infinito se o total mudar no
 * meio do caminho) ou ao atingir `maxPages`. `truncated` avisa que existem mais itens do que os carregados.
 */
export async function fetchAllPages<T>(
  getPage: (limit: number, offset: number) => Promise<Page<T>>,
  { pageSize = PAGE_SIZE, maxPages = MAX_PAGES } = {},
): Promise<{ items: T[]; total: number; truncated: boolean }> {
  const items: T[] = [];
  let total = 0;
  for (let page = 0; page < maxPages; page++) {
    const result = await getPage(pageSize, items.length);
    total = result.total;
    if (result.data.length === 0) break;
    items.push(...result.data);
    if (items.length >= total) break;
  }
  return { items, total, truncated: items.length < total };
}

/** Itens agrupados pela ordem das categorias (a API já entrega os itens ordenados dentro de cada uma). */
export function groupByCategory<C extends CategoryRef, I extends { category_id: string }>(
  categories: readonly C[],
  items: readonly I[],
): { category: C; items: I[] }[] {
  return categories.map((category) => ({ category, items: items.filter((item) => item.category_id === category.id) }));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 tamanhos, 1 adicional" / "Sem opções". */
export function summarizeOptions(options: readonly { kind: string }[]): string {
  const sizes = options.filter((o) => o.kind === "size").length;
  const addons = options.length - sizes;
  const parts = [
    sizes ? plural(sizes, "tamanho", "tamanhos") : null,
    addons ? plural(addons, "adicional", "adicionais") : null,
  ];
  return parts.filter(Boolean).join(", ") || "Sem opções";
}
