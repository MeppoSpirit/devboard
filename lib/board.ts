import { store } from "./store";
import { orderFor } from "./order";
import {
  COLUMNS,
  COLUMN_LABELS,
  type BoardState,
  type Card,
  type ColumnId,
  type Part,
  type Report,
  type Tag,
  type Tags,
  type WorkColumn,
} from "./types";

const WORK: WorkColumn[] = ["wyatt", "both", "sam"];
const isWork = (c: string): c is WorkColumn => (WORK as string[]).includes(c);
const uid = () => crypto.randomUUID().slice(0, 8);

export class BoardError extends Error {
  status = 400;
}

/* ---------- name / id resolution (lets the API and Claude use plain words) ---------- */

export function resolveColumn(input: string): ColumnId {
  const s = input.trim().toLowerCase().replace(/[\s_-]+/g, "");
  const alias: Record<string, ColumnId> = {
    ideas: "ideas", idea: "ideas", backlog: "ideas",
    todo: "todo", "to do": "todo", next: "todo",
    wyatt: "wyatt", sam: "sam", both: "both", together: "both",
    done: "done", finished: "done", complete: "done", completed: "done",
  };
  const hit = alias[s] ?? (COLUMNS as readonly string[]).find((c) => c === s);
  if (!hit) throw new BoardError(`Unknown column "${input}". Use one of: ${COLUMNS.join(", ")}`);
  return hit as ColumnId;
}

function resolveTag(list: Tag[], input: string | null | undefined, kind: string): string | null {
  if (input === null || input === undefined || input === "") return null;
  const s = input.trim().toLowerCase();
  const t = list.find((x) => x.id === input || x.name.toLowerCase() === s);
  if (!t) throw new BoardError(`Unknown ${kind} "${input}". Existing: ${list.map((x) => x.name).join(", ") || "none"}`);
  return t.id;
}

/* ---------- column transitions ---------- */

function enterColumn(card: Card, to: ColumnId, now: number, partId?: string) {
  card.history.push({ at: now, to, ...(partId ? { part: partId } : {}) });
  if (isWork(to)) {
    if (!card.startedAt) card.startedAt = now;
    if (!partId) card.lastWorkColumn = to;
  }
}

function finishCard(card: Card, now: number) {
  card.column = "done";
  card.completedAt = now;
  if (card.parts?.length) {
    const who = new Set(card.parts.map((p) => p.completedBy).filter(Boolean));
    card.completedBy = who.size > 1 || who.has("both") ? "both" : ((who.values().next().value as WorkColumn) ?? null);
  } else {
    card.completedBy = card.lastWorkColumn;
  }
}

function checkMerge(card: Card, now: number) {
  if (card.column === "split" && card.parts?.length && card.parts.every((p) => p.column === "done")) {
    finishCard(card, now);
    return true;
  }
  return false;
}

/* ---------- actions ---------- */

export type Action =
  | { type: "create"; title: string; description?: string; column?: string; typeId?: string | null; levelId?: string | null; top?: boolean }
  | { type: "update"; id: string; title?: string; description?: string; typeId?: string | null; levelId?: string | null }
  | { type: "move"; id: string; column: string; beforeKey?: string | null }
  | { type: "split"; id: string; parts: { title: string; column?: string }[] }
  | { type: "addPart"; id: string; title: string; column?: string }
  | { type: "updatePart"; id: string; partId: string; title?: string }
  | { type: "movePart"; id: string; partId: string; column: string; beforeKey?: string | null }
  | { type: "removePart"; id: string; partId: string }
  | { type: "merge"; id: string; column?: string }
  | { type: "reopen"; id: string; column?: string }
  | { type: "delete"; id: string }
  | { type: "saveTags"; tags: Tags };

export async function applyAction(a: Action): Promise<{ card?: Card; merged?: boolean }> {
  const s = store();
  const now = Date.now();

  if (a.type === "saveTags") {
    for (const k of ["types", "levels"] as const)
      for (const t of a.tags[k]) {
        if (!t.id) t.id = `${k[0]}-${uid()}`;
        if (!/^#[0-9a-f]{6}$/i.test(t.color)) throw new BoardError(`Bad colour "${t.color}" (use #rrggbb)`);
      }
    await s.putTags(a.tags);
    return {};
  }

  const tags = await s.getTags();

  if (a.type === "create") {
    if (!a.title?.trim()) throw new BoardError("title is required");
    const cards = await s.allCards();
    const column = a.column ? resolveColumn(a.column) : "ideas";
    const card: Card = {
      id: uid(),
      title: a.title.trim(),
      description: a.description ?? "",
      column,
      order: orderFor(cards, column, null, a.top),
      typeId: resolveTag(tags.types, a.typeId, "type"),
      levelId: resolveTag(tags.levels, a.levelId, "level"),
      parts: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
      completedBy: null,
      lastWorkColumn: null,
      history: [],
    };
    enterColumn(card, column, now);
    if (column === "done") finishCard(card, now);
    await s.putCard(card);
    return { card };
  }

  const card = await s.getCard(a.id);
  if (!card) {
    const e = new BoardError(`No card with id "${a.id}"`);
    e.status = 404;
    throw e;
  }
  card.updatedAt = now;

  switch (a.type) {
    case "delete":
      await s.deleteCard(card.id);
      return {};

    case "update":
      if (a.title !== undefined) card.title = a.title.trim() || card.title;
      if (a.description !== undefined) card.description = a.description;
      if (a.typeId !== undefined) card.typeId = resolveTag(tags.types, a.typeId, "type");
      if (a.levelId !== undefined) card.levelId = resolveTag(tags.levels, a.levelId, "level");
      break;

    case "move": {
      const to = resolveColumn(a.column);
      if (card.column === "split") throw new BoardError("Card is split — move its parts, or merge it first");
      const cards = (await s.allCards()).filter((c) => c.id !== card.id);
      card.order = orderFor(cards, to, a.beforeKey);
      if (card.column !== to) {
        card.column = to;
        enterColumn(card, to, now);
        if (to === "done") finishCard(card, now);
      }
      break;
    }

    case "split": {
      if (card.column === "done") throw new BoardError("Card is already finished");
      if (!a.parts?.length) throw new BoardError("Give at least one part");
      const cards = await s.allCards();
      const base = card.column === "split" ? null : card.column;
      card.parts = card.parts ?? [];
      for (const p of a.parts) {
        const col = p.column ? resolveColumn(p.column) : base ?? "todo";
        const part: Part = { id: uid(), title: p.title.trim(), column: col, order: orderFor(cards, col), completedAt: null, completedBy: null };
        card.parts.push(part);
        enterColumn(card, col, now, part.id);
      }
      card.column = "split";
      break;
    }

    case "addPart": {
      if (card.column !== "split" || !card.parts) return applyAction({ type: "split", id: card.id, parts: [{ title: a.title, column: a.column }] });
      const cards = await s.allCards();
      const col = a.column ? resolveColumn(a.column) : "todo";
      const part: Part = { id: uid(), title: a.title.trim(), column: col, order: orderFor(cards, col), completedAt: null, completedBy: null };
      card.parts.push(part);
      enterColumn(card, col, now, part.id);
      break;
    }

    case "updatePart": {
      const p = card.parts?.find((x) => x.id === a.partId);
      if (!p) throw new BoardError("No such part");
      if (a.title !== undefined) p.title = a.title.trim() || p.title;
      break;
    }

    case "movePart": {
      const p = card.parts?.find((x) => x.id === a.partId);
      if (!p) throw new BoardError("No such part");
      const to = resolveColumn(a.column);
      const cards = (await s.allCards()).map((c) =>
        c.id === card.id ? { ...c, parts: c.parts?.filter((x) => x.id !== p.id) ?? null } : c
      );
      p.order = orderFor(cards, to, a.beforeKey);
      if (p.column !== to) {
        const from = p.column;
        p.column = to;
        enterColumn(card, to, now, p.id);
        if (to === "done") {
          p.completedAt = now;
          p.completedBy = isWork(from) ? from : null;
        } else {
          p.completedAt = null;
          p.completedBy = null;
        }
      }
      const merged = checkMerge(card, now);
      await s.putCard(card);
      return { card, merged };
    }

    case "removePart": {
      if (!card.parts) break;
      card.parts = card.parts.filter((p) => p.id !== a.partId);
      if (!card.parts.length) {
        card.parts = null;
        card.column = "todo";
        card.order = orderFor(await s.allCards(), "todo");
      } else checkMerge(card, now);
      break;
    }

    case "merge": {
      // fold the parts back into one card without finishing it
      if (card.column !== "split") break;
      const to = a.column
        ? resolveColumn(a.column)
        : (card.parts?.map((p) => p.column).find((c) => c !== "done") ?? "todo");
      card.parts = null;
      card.column = to;
      card.order = orderFor(await s.allCards(), to);
      enterColumn(card, to, now);
      if (to === "done") finishCard(card, now);
      break;
    }

    case "reopen": {
      const to = a.column ? resolveColumn(a.column) : "todo";
      card.parts = card.parts?.map((p) => ({ ...p, column: to, completedAt: null, completedBy: null })) ?? null;
      card.column = card.parts ? "split" : to;
      card.completedAt = null;
      card.completedBy = null;
      card.order = orderFor(await s.allCards(), to);
      enterColumn(card, to, now);
      break;
    }
  }

  await s.putCard(card);
  return { card };
}

/* ---------- reads ---------- */

export async function getBoard(): Promise<BoardState> {
  const s = store();
  const [cards, tags] = await Promise.all([s.allCards(), s.getTags()]);
  const open = cards.filter((c) => c.column !== "done");
  return { cards: open, doneCount: cards.length - open.length, tags };
}

export async function searchDone(q = "", limit = 60) {
  const s = store();
  const [cards, tags] = await Promise.all([s.allCards(), s.getTags()]);
  const needle = q.trim().toLowerCase();
  const name = (list: Tag[], id: string | null) => list.find((t) => t.id === id)?.name ?? "";
  return cards
    .filter((c) => c.column === "done")
    .filter((c) => {
      if (!needle) return true;
      const hay = [c.title, c.description, name(tags.types, c.typeId), name(tags.levels, c.levelId), c.completedBy ?? "", ...(c.parts?.map((p) => p.title) ?? [])]
        .join(" ")
        .toLowerCase();
      return needle.split(/\s+/).every((w) => hay.includes(w));
    })
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
    .slice(0, limit);
}

/** Card with tag names attached — used by the API/connector so Claude sees words, not ids */
export function describeCard(c: Card, tags: Tags) {
  const t = tags.types.find((x) => x.id === c.typeId);
  const l = tags.levels.find((x) => x.id === c.levelId);
  return {
    id: c.id,
    title: c.title,
    description: c.description || undefined,
    column: c.column,
    type: t?.name ?? null,
    level: l?.name ?? null,
    parts: c.parts?.map((p) => ({ id: p.id, title: p.title, column: p.column })) ?? undefined,
    createdAt: new Date(c.createdAt).toISOString(),
    completedAt: c.completedAt ? new Date(c.completedAt).toISOString() : undefined,
    completedBy: c.completedBy ?? undefined,
  };
}

/* ---------- reports ---------- */

const DAY = 86_400_000;
const fmtDate = (t: number) => new Date(t).toISOString().slice(0, 10);

export function monthRange(month?: string) {
  // month = "YYYY-MM"; default = last full month (UTC)
  const now = new Date();
  let y: number, m: number;
  if (month && /^\d{4}-\d{2}$/.test(month)) [y, m] = month.split("-").map(Number) as [number, number];
  else {
    y = now.getUTCFullYear();
    m = now.getUTCMonth(); // last month, 1-based
    if (m === 0) { y -= 1; m = 12; }
  }
  return { from: Date.UTC(y, m - 1, 1), to: Date.UTC(y, m, 1) };
}

export async function buildReport(from: number, to: number): Promise<Report> {
  const s = store();
  const [cards, tags] = await Promise.all([s.allCards(), s.getTags()]);
  const inRange = (t: number | null) => t !== null && t >= from && t < to;
  const done = cards.filter((c) => c.column === "done" && inRange(c.completedAt));

  const count = <K extends string>(keys: K[]) => keys.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {} as Record<string, number>);
  const byPerson = count(done.map((c) => (c.completedBy ? COLUMN_LABELS[c.completedBy] : "Unassigned")));
  const tally = (list: Tag[], key: "typeId" | "levelId") => {
    const m = count(done.map((c) => c[key] ?? "none"));
    return Object.entries(m)
      .map(([id, n]) => {
        const t = list.find((x) => x.id === id);
        return { name: t?.name ?? "Untagged", color: t?.color ?? "#999999", count: n };
      })
      .sort((a, b) => b.count - a.count);
  };
  const cycles = done.filter((c) => c.startedAt).map((c) => (c.completedAt! - c.startedAt!) / DAY).sort((a, b) => a - b);
  const avg = cycles.length ? cycles.reduce((a, b) => a + b, 0) / cycles.length : null;
  const median = cycles.length ? cycles[Math.floor(cycles.length / 2)] : null;
  const openCols = cards.flatMap((c) =>
    c.column === "split" ? (c.parts ?? []).filter((p) => p.column !== "done").map((p) => p.column) : c.column === "done" ? [] : [c.column]
  );
  const openNow: Record<string, number> = {};
  for (const col of COLUMNS) {
    const n = openCols.filter((c) => c === col).length;
    if (n) openNow[COLUMN_LABELS[col]] = n;
  }

  const name = (list: Tag[], id: string | null) => list.find((t) => t.id === id)?.name ?? null;
  const items = done
    .sort((a, b) => a.completedAt! - b.completedAt!)
    .map((c) => ({
      id: c.id,
      title: c.title,
      type: name(tags.types, c.typeId),
      level: name(tags.levels, c.levelId),
      by: c.completedBy ? COLUMN_LABELS[c.completedBy] : null,
      completedAt: c.completedAt!,
    }));

  const r: Report = {
    from,
    to,
    completed: done.length,
    created: cards.filter((c) => inRange(c.createdAt)).length,
    started: cards.filter((c) => inRange(c.startedAt)).length,
    byPerson,
    byType: tally(tags.types, "typeId"),
    byLevel: tally(tags.levels, "levelId"),
    avgCycleDays: avg === null ? null : Math.round(avg * 10) / 10,
    medianCycleDays: median === null ? null : Math.round(median * 10) / 10,
    splitCardsCompleted: done.filter((c) => c.parts?.length).length,
    openNow,
    items,
    markdown: "",
  };

  const lines = [
    `# Dev report: ${fmtDate(from)} to ${fmtDate(to - 1)}`,
    "",
    `- **Finished:** ${r.completed} card${r.completed === 1 ? "" : "s"} (${r.splitCardsCompleted} were split work)`,
    `- **New ideas/cards added:** ${r.created}`,
    `- **Cards started:** ${r.started}`,
    `- **Cycle time:** ${r.avgCycleDays ?? "–"} days avg, ${r.medianCycleDays ?? "–"} median (first picked up → finished)`,
    "",
    "## By person",
    ...Object.entries(byPerson).map(([k, v]) => `- ${k}: ${v}`),
    "",
    "## By type",
    ...r.byType.map((t) => `- ${t.name}: ${t.count}`),
    "",
    "## By level",
    ...r.byLevel.map((t) => `- ${t.name}: ${t.count}`),
    "",
    "## Finished",
    ...items.map((i) => `- ${fmtDate(i.completedAt)} · **${i.title}**${i.type ? ` [${i.type}]` : ""}${i.level ? ` (${i.level})` : ""}${i.by ? ` by ${i.by}` : ""}`),
    "",
    "## Open right now",
    ...Object.entries(openNow).map(([k, v]) => `- ${k}: ${v}`),
  ];
  r.markdown = lines.join("\n");
  return r;
}
