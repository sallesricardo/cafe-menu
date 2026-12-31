import type { Menu } from "./menu";

export type MenuCategory = Menu["categories"][number];

/**
 * Normaliza texto para comparação: sem acentos, minúsculo, espaços colapsados.
 * "Pão de Queijo" e "pao  de queijo" viram o mesmo texto.
 */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Categorias com os itens que casam com a busca (nome ou descrição). Busca vazia devolve tudo. */
export function filterCategories(categories: readonly MenuCategory[], query: string): MenuCategory[] {
  const needle = normalizeText(query);
  if (needle === "") return categories.map((category) => ({ ...category }));
  return categories
    .map((category) => ({
      ...category,
      items: category.items.filter((item) => normalizeText(`${item.name} ${item.description ?? ""}`).includes(needle)),
    }))
    .filter((category) => category.items.length > 0);
}

export function countItems(categories: readonly MenuCategory[]): number {
  return categories.reduce((total, category) => total + category.items.length, 0);
}

/** Itens em destaque, de todas as categorias, na ordem em que aparecem (esgotado também aparece). */
export function featuredItems(categories: readonly MenuCategory[]): MenuCategory["items"] {
  return categories.flatMap((category) => category.items.filter((item) => item.featured));
}
