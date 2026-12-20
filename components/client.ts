"use client";
import { createContext, useContext } from "react";
import type { Action } from "@/lib/board";
import type { BoardState, Card, Report, Tags } from "@/lib/types";

export type Theme = "kawaii" | "liminal";
export const ThemeCtx = createContext<Theme>("kawaii");
export const useTheme = () => useContext(ThemeCtx);

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (r.status === 401) {
    location.href = "/login";
    throw new Error("Signed out");
  }
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
  return body as T;
}

export const api = {
  board: () => fetch("/api/board", { cache: "no-store" }).then((r) => json<BoardState>(r)),
  act: (a: Action) =>
    fetch("/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a) }).then((r) =>
      json<{ board: BoardState; card?: Card; merged?: boolean }>(r)
    ),
  done: (q: string) => fetch(`/api/done?q=${encodeURIComponent(q)}`, { cache: "no-store" }).then((r) => json<Card[]>(r)),
  report: (month: string) => fetch(`/api/report?month=${month}`, { cache: "no-store" }).then((r) => json<Report>(r)),
};

export function tagStyle(card: Card, tags: Tags): React.CSSProperties {
  const t = tags.types.find((x) => x.id === card.typeId);
  const l = tags.levels.find((x) => x.id === card.levelId);
  const s: Record<string, string> = {};
  if (t) s["--type"] = t.color;
  if (l) s["--level"] = l.color;
  return s as React.CSSProperties;
}

export const fmtDay = (t: number | null) =>
  t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";
