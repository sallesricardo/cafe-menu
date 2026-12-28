import { cacheLife, cacheTag } from "next/cache";

import { API_URL } from "./api/server";
import type { components } from "./api/schema";

export type Menu = components["schemas"]["MenuOut"];

/** Tag única por cafeteria: a API a invalida quando o painel muda o cardápio (ver revalidateMenu). */
export const menuTag = (slug: string) => `menu:${slug.toLowerCase()}`;

/**
 * Cardápio público, em cache. `"use cache"` guarda o resultado; a tag permite invalidar só este cardápio.
 * Não lê cookies nem parâmetros de requisição: é o mesmo para qualquer visitante.
 */
export async function getMenu(slug: string): Promise<Menu | null> {
  "use cache";
  cacheTag(menuTag(slug));
  cacheLife("max");

  const response = await fetch(`${API_URL}/t/${encodeURIComponent(slug)}/menu`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`cardápio indisponível (${response.status})`);
  return (await response.json()) as Menu;
}
