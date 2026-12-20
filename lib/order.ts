import type { Card, ColumnId } from "./types";

/** Every visible item in a column: whole cards plus parts of split cards, sorted. */
export function itemsInColumn(cards: Card[], col: ColumnId) {
  const out: { order: number; cardId: string; partId?: string; key: string }[] = [];
  for (const c of cards) {
    if (c.column === col) out.push({ order: c.order, cardId: c.id, key: c.id });
    if (c.column === "split" && c.parts)
      for (const p of c.parts)
        if (p.column === col) out.push({ order: p.order, cardId: c.id, partId: p.id, key: `${c.id}:${p.id}` });
  }
  return out.sort((a, b) => a.order - b.order);
}

/** Order value placing an item before `beforeKey` ("cardId" or "cardId:partId"), or at the end/top. */
export function orderFor(cards: Card[], col: ColumnId, beforeKey?: string | null, atTop = false) {
  const items = itemsInColumn(cards, col);
  if (!items.length) return 1000;
  if (atTop) return items[0].order - 1000;
  if (!beforeKey) return items[items.length - 1].order + 1000;
  const idx = items.findIndex((i) => i.key === beforeKey);
  if (idx === -1) return items[items.length - 1].order + 1000;
  const prev = idx > 0 ? items[idx - 1].order : items[idx].order - 2000;
  return (prev + items[idx].order) / 2;
}
