/** Move o item de `from` para `to` sem alterar a lista original. Índices fora da lista não fazem nada. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const outOfRange = (i: number) => i < 0 || i >= items.length;
  if (from === to || outOfRange(from) || outOfRange(to)) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Resultado de soltar o item `activeId` sobre `overId` (arrastar e soltar).
 * Devolve a nova ordem, ou `null` quando nada muda (soltou no mesmo lugar, fora da lista ou em id desconhecido).
 */
export function applyDragEnd<T extends { id: string }>(
  items: readonly T[],
  activeId: string,
  overId: string | null | undefined,
): T[] | null {
  if (!overId || activeId === overId) return null;
  const from = items.findIndex((item) => item.id === activeId);
  const to = items.findIndex((item) => item.id === overId);
  if (from < 0 || to < 0) return null;
  return moveItem(items, from, to);
}
